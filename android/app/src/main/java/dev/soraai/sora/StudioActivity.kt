package dev.soraai.sora

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Bundle
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.EditText
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors

/**
 * The five newer Sora features, natively: memory, deep research, the coding agent, the multi-agent
 * chain and the design studio. Every screen calls the same worker route the website calls, so the
 * answer is the same answer, and nothing here opens the site in a browser.
 */
class StudioActivity : AppCompatActivity() {

    companion object {
        const val EXTRA_FEATURE = "feature"
        private const val HUB = "hub"
    }

    private lateinit var prefs: Prefs
    private val worker = Executors.newSingleThreadExecutor()
    private lateinit var body: LinearLayout
    private lateinit var heading: TextView
    private var screen = HUB

    private val ar: Boolean
        get() = prefs.appLanguage.ifEmpty { "ar" } == "ar"

    private val language: String
        get() = if (ar) "Arabic" else "English"

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = Prefs(this)

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(getColor(R.color.bg))
        }
        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(8, 8, 8, 8)
        }
        bar.addView(ImageView(this).apply {
            setImageResource(R.drawable.ic_close)
            setColorFilter(getColor(R.color.fg))
            setPadding(16, 12, 16, 12)
            contentDescription = getString(R.string.settings_close)
            setOnClickListener { if (screen == HUB) finish() else showHub() }
        }, LinearLayout.LayoutParams(dp(48), dp(48)))
        heading = TextView(this).apply {
            textSize = 17f
            setTextColor(getColor(R.color.fg))
            text = getString(R.string.studio_hub_title)
        }
        bar.addView(heading, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        root.addView(bar)

        body = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(8), dp(16), dp(32))
        }
        root.addView(ScrollView(this).apply { addView(body) })
        setContentView(root)

        val start = intent?.getStringExtra(EXTRA_FEATURE)
        if (start.isNullOrBlank()) showHub() else showFeature(start)
    }

    override fun onDestroy() {
        worker.shutdownNow()
        super.onDestroy()
    }

    // ---- the hub: five entries, one line each ----

    private fun showHub() {
        screen = HUB
        heading.text = getString(R.string.studio_hub_title)
        body.removeAllViews()
        body.addView(entry("memory", R.string.studio_memory, R.string.studio_memory_note))
        body.addView(entry("research", R.string.studio_research, R.string.studio_research_note))
        body.addView(entry("code", R.string.studio_code, R.string.studio_code_note))
        body.addView(entry("agents", R.string.studio_agents, R.string.studio_agents_note))
        body.addView(entry("design", R.string.studio_design, R.string.studio_design_note))
        body.addView(entry("deck", R.string.studio_deck, R.string.studio_deck_note))
        body.addView(entry("coder", R.string.studio_coder, R.string.studio_coder_note))
        // Cyber is the owner's tab: it is added only after the server says this session is the owner.
        worker.execute {
            val role = runCatching { Api.withSession(prefs) { Api.role() } }.getOrDefault("user")
            if (role == "owner") {
                runOnUiThread {
                    if (screen == HUB) body.addView(entry("cyber", R.string.studio_cyber, R.string.studio_cyber_note))
                }
            }
        }
    }

    private fun entry(key: String, titleRes: Int, noteRes: Int): View {
        val card = card()
        card.addView(title(getString(titleRes)))
        card.addView(note(getString(noteRes)))
        card.setOnClickListener { showFeature(key) }
        return card
    }

    private fun showFeature(key: String) {
        screen = key
        body.removeAllViews()
        when (key) {
            "memory" -> {
                heading.text = getString(R.string.studio_memory)
                showMemory()
            }
            "research" -> {
                heading.text = getString(R.string.studio_research)
                showResearch()
            }
            "code" -> {
                heading.text = getString(R.string.studio_code)
                showCode()
            }
            "agents" -> {
                heading.text = getString(R.string.studio_agents)
                showAgents()
            }
            "design" -> {
                heading.text = getString(R.string.studio_design)
                showDesign()
            }
            "deck" -> {
                heading.text = getString(R.string.studio_deck)
                showDeck()
            }
            "coder" -> {
                heading.text = getString(R.string.studio_coder)
                showCoder(false)
            }
            "cyber" -> {
                heading.text = getString(R.string.studio_cyber)
                showCyberChat()
            }
            else -> showHub()
        }
    }

    // ---- memory ----

    private fun showMemory() {
        val list = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val hint = note(getString(R.string.studio_memory_note))
        body.addView(hint)

        val input = field(getString(R.string.studio_fact_hint))
        body.addView(input)
        body.addView(action(getString(R.string.studio_save)) {
            val fact = input.text.toString().trim()
            if (fact.isEmpty()) return@action
            input.setText("")
            worker.execute {
                val failure = runCatching { Api.withSession(prefs) { Api.memoryAdd(fact) } }.exceptionOrNull()
                runOnUiThread {
                    if (failure != null) toast(failure.message ?: getString(R.string.studio_failed))
                    loadMemories(list)
                }
            }
        })

        body.addView(list)
        loadMemories(list)
    }

    private fun loadMemories(list: LinearLayout) {
        list.removeAllViews()
        list.addView(note(getString(R.string.studio_working)))
        worker.execute {
            val result = runCatching { Api.withSession(prefs) { Api.memoryList() } }
            runOnUiThread {
                list.removeAllViews()
                val items = result.getOrNull()
                if (items == null) {
                    list.addView(note(result.exceptionOrNull()?.message ?: getString(R.string.studio_failed)))
                    return@runOnUiThread
                }
                if (items.isEmpty()) {
                    list.addView(note(getString(R.string.studio_empty_memory)))
                    return@runOnUiThread
                }
                for (item in items) list.addView(memoryRow(item.first, item.second, list))
            }
        }
    }

    private fun memoryRow(id: String, fact: String, list: LinearLayout): View {
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(12), dp(10), dp(12), dp(10))
            background = rounded(getColor(R.color.surface_raised), 12)
        }
        row.addView(TextView(this).apply {
            text = fact
            textSize = 14f
            setTextColor(getColor(R.color.fg))
        }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
            marginEnd = dp(10)
        })
        row.addView(TextView(this).apply {
            text = "×"
            textSize = 20f
            setTextColor(getColor(R.color.danger))
            setPadding(dp(10), dp(4), dp(10), dp(4))
            contentDescription = getString(R.string.studio_fact_delete)
            setOnClickListener {
                it.isEnabled = false
                worker.execute {
                    val failure = runCatching { Api.withSession(prefs) { Api.memoryDelete(id) } }.exceptionOrNull()
                    runOnUiThread {
                        if (failure != null) {
                            it.isEnabled = true
                            toast(failure.message ?: getString(R.string.studio_failed))
                        } else {
                            loadMemories(list)
                        }
                    }
                }
            }
        })
        val wrapper = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(0, 0, 0, dp(8))
            addView(row)
        }
        return wrapper
    }

    // ---- deep research ----

    private fun showResearch() {
        body.addView(note(getString(R.string.studio_research_note)))
        val input = field(getString(R.string.studio_question_hint))
        body.addView(input)
        val out = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        body.addView(action(getString(R.string.studio_run)) {
            val question = input.text.toString().trim()
            if (question.isEmpty()) return@action
            out.removeAllViews()
            out.addView(note(getString(R.string.studio_working)))
            worker.execute {
                val result = runCatching { Api.withSession(prefs) { Api.research(question, language) } }
                runOnUiThread { renderResearch(out, result) }
            }
        })
        body.addView(out)
    }

    private fun renderResearch(out: LinearLayout, result: Result<JSONObject>) {
        out.removeAllViews()
        val json = result.getOrNull()
        if (json == null) {
            out.addView(note(result.exceptionOrNull()?.message ?: getString(R.string.studio_failed)))
            return
        }
        val brief = json.optString("brief").trim()
        val sources = json.optJSONArray("sources") ?: JSONArray()
        val noteText = json.optString("note").trim()
        if (brief.isNotEmpty()) {
            out.addView(selectable(brief))
        } else {
            out.addView(note(if (noteText.isNotEmpty()) noteText else getString(R.string.studio_no_sources)))
        }
        if (sources.length() > 0) {
            out.addView(sectionLabel(getString(R.string.studio_sources)))
            for (i in 0 until sources.length()) {
                val source = sources.optJSONObject(i) ?: continue
                val url = source.optString("url")
                val label = "${source.optInt("n", i + 1)}. ${source.optString("title").ifBlank { url }}"
                out.addView(link(label, url))
            }
        }
    }

    // ---- coding agent ----

    private fun showCode() {
        body.addView(note(getString(R.string.studio_code_note)))
        val input = field(getString(R.string.studio_brief_hint))
        input.inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE
        input.minLines = 2
        body.addView(input)
        val out = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        body.addView(action(getString(R.string.studio_run)) {
            val request = input.text.toString().trim()
            if (request.isEmpty()) return@action
            out.removeAllViews()
            out.addView(note(getString(R.string.studio_working)))
            worker.execute {
                val result = runCatching { Api.withSession(prefs) { Api.codeBuild(request, language) } }
                runOnUiThread { renderCode(out, result) }
            }
        })
        body.addView(out)
    }

    private fun renderCode(out: LinearLayout, result: Result<JSONObject>) {
        out.removeAllViews()
        val json = result.getOrNull()
        if (json == null) {
            out.addView(note(result.exceptionOrNull()?.message ?: getString(R.string.studio_failed)))
            return
        }
        val files = json.optJSONArray("files") ?: JSONArray()
        if (files.length() == 0) {
            val why = json.optString("note").trim()
            out.addView(note(if (why.isNotEmpty()) why else getString(R.string.studio_no_files)))
            return
        }
        val codeView = TextView(this).apply {
            textSize = 12.5f
            typeface = Typeface.MONOSPACE
            setTextColor(getColor(R.color.fg))
            setTextIsSelectable(true)
            setPadding(dp(12), dp(12), dp(12), dp(12))
            background = rounded(getColor(R.color.surface_raised), 12)
        }
        val tabs = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        fun select(index: Int) {
            val file = files.optJSONObject(index) ?: return
            codeView.text = file.optString("content")
            for (i in 0 until tabs.childCount) {
                val tab = tabs.getChildAt(i) as TextView
                tab.setTextColor(getColor(if (i == index) R.color.fg else R.color.muted))
            }
        }
        for (i in 0 until files.length()) {
            val file = files.optJSONObject(i) ?: continue
            val tab = TextView(this).apply {
                text = file.optString("path").ifBlank { "file-${i + 1}" }
                textSize = 12.5f
                setPadding(dp(10), dp(6), dp(10), dp(6))
                setOnClickListener { select(i) }
            }
            tabs.addView(tab)
        }
        out.addView(sectionLabel(getString(R.string.studio_files)))
        out.addView(ScrollView(this).apply {
            isHorizontalScrollBarEnabled = true
            addView(tabs)
        })
        out.addView(codeView, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(320)).apply {
            topMargin = dp(8)
        })
        out.addView(action(getString(R.string.studio_copy)) {
            copy(codeView.text.toString())
            toast(getString(R.string.studio_copied))
        })
        val howToRun = json.optString("howToRun").trim()
        if (howToRun.isNotEmpty()) {
            out.addView(sectionLabel(getString(R.string.studio_how_to_run)))
            out.addView(selectable(howToRun))
        }
        select(0)
    }

    // ---- multi-agent ----

    private fun showAgents() {
        body.addView(note(getString(R.string.studio_agents_note)))
        val input = field(getString(R.string.studio_task_hint))
        input.inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE
        input.minLines = 2
        body.addView(input)
        val out = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        body.addView(action(getString(R.string.studio_run)) {
            val task = input.text.toString().trim()
            if (task.isEmpty()) return@action
            out.removeAllViews()
            out.addView(note(getString(R.string.studio_working)))
            worker.execute {
                val result = runCatching { Api.withSession(prefs) { Api.agentsRun(task, language) } }
                runOnUiThread { renderAgents(out, result) }
            }
        })
        body.addView(out)
    }

    private fun renderAgents(out: LinearLayout, result: Result<JSONObject>) {
        out.removeAllViews()
        val json = result.getOrNull()
        if (json == null) {
            out.addView(note(result.exceptionOrNull()?.message ?: getString(R.string.studio_failed)))
            return
        }
        val steps = json.optJSONArray("steps") ?: JSONArray()
        if (steps.length() > 0) out.addView(sectionLabel(getString(R.string.studio_steps)))
        for (i in 0 until steps.length()) {
            val step = steps.optJSONObject(i) ?: continue
            val card = card()
            card.addView(note(step.optString("role")))
            card.addView(title(step.optString("title").ifBlank { step.optString("role") }))
            card.addView(selectable(step.optString("text")))
            out.addView(card)
        }
        val final = json.optString("final").trim()
        val why = json.optString("note").trim()
        if (final.isNotEmpty()) {
            out.addView(sectionLabel(getString(R.string.studio_final)))
            out.addView(selectable(final))
            out.addView(action(getString(R.string.studio_copy)) {
                copy(final)
                toast(getString(R.string.studio_copied))
            })
        } else if (why.isNotEmpty()) {
            out.addView(note(why))
        }
    }

    // ---- cyber: a chat thread, the same shape as the main chat ----

    private fun showCyberChat() {
        body.addView(note(getString(R.string.studio_cyber_note)))
        val thread = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(0, dp(4), 0, dp(8))
        }
        body.addView(thread)

        val input = field(getString(R.string.studio_cyber_hint))
        body.addView(input)
        val sendButton = action(getString(R.string.studio_coder_send)) {
            val question = input.text.toString().trim()
            if (question.isEmpty()) return@action
            input.setText("")
            thread.addView(userBubble(question))
            val thinking = note(getString(R.string.studio_working))
            thread.addView(thinking)
            worker.execute {
                val result = runCatching { Api.withSession(prefs) { Api.cyberAsk(question, JSONArray()) } }
                runOnUiThread {
                    thread.removeView(thinking)
                    val json = result.getOrNull()
                    val reply = json?.optString("reply").orEmpty()
                    if (reply.isBlank()) {
                        thread.addView(note(result.exceptionOrNull()?.message ?: json?.optString("error")?.ifBlank { null } ?: getString(R.string.studio_failed)))
                    } else {
                        thread.addView(assistantBubble(reply, json?.optString("model").orEmpty()))
                    }
                }
            }
        }
        body.addView(sendButton)
    }

    /** His line: the same rounded bubble the main chat draws, on the right. */
    private fun userBubble(text: String): View {
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.END
            setPadding(0, dp(4), 0, dp(4))
        }
        row.addView(TextView(this).apply {
            this.text = text
            textSize = 15f
            setTextColor(getColor(R.color.fg))
            setBackground(rounded(getColor(R.color.surface_raised), 18))
            setPadding(dp(14), dp(10), dp(14), dp(10))
            // A short message stays short: the bubble grows with the text up to 80% of the width.
            maxWidth = (resources.displayMetrics.widthPixels * 0.8).toInt()
        }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        return row
    }

    /** The answer: plain text on the left, the model named above it, selectable so it can be copied. */
    private fun assistantBubble(text: String, model: String): View {
        val col = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(0, dp(4), 0, dp(10))
        }
        if (model.isNotBlank()) col.addView(sectionLabel(model))
        col.addView(TextView(this).apply {
            this.text = text
            textSize = 14.5f
            setTextColor(getColor(R.color.fg))
            setTextIsSelectable(true)
            setLineSpacing(dp(3).toFloat(), 1f)
            setPadding(0, 0, 0, 0)
        })
        return col
    }

    // ---- coder, and the owner's cyber tab ----

    private fun showCoder(cyber: Boolean) {
        body.addView(note(getString(if (cyber) R.string.studio_cyber_note else R.string.studio_coder_note)))
        val input = field(getString(if (cyber) R.string.studio_cyber_hint else R.string.studio_coder_hint))
        body.addView(input)
        val out = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        body.addView(action(getString(R.string.studio_coder_send)) {
            val question = input.text.toString().trim()
            if (question.isEmpty()) return@action
            out.removeAllViews()
            out.addView(note(getString(R.string.studio_working)))
            worker.execute {
                val result = runCatching {
                    Api.withSession(prefs) {
                        if (cyber) Api.cyberAsk(question, JSONArray()) else Api.coderAsk(question, JSONArray())
                    }
                }
                runOnUiThread { renderCoder(out, result, cyber) }
            }
        })
        body.addView(out)
    }

    private fun renderCoder(out: LinearLayout, result: Result<JSONObject>, cyber: Boolean) {
        out.removeAllViews()
        val json = result.getOrNull()
        if (json == null) {
            out.addView(note(result.exceptionOrNull()?.message ?: getString(R.string.studio_failed)))
            return
        }
        val card = card()
        card.addView(sectionLabel(json.optString("model").ifBlank { if (cyber) "Cyber" else "Coder" }))
        // The answer is code: monospace and selectable, so it can be copied as it is.
        val answer = TextView(this).apply {
            text = json.optString("reply")
            textSize = 13f
            typeface = Typeface.MONOSPACE
            setTextColor(getColor(R.color.fg))
            setTextIsSelectable(true)
            setPadding(0, dp(4), 0, dp(6))
        }
        card.addView(answer)
        out.addView(card)
        out.addView(action(getString(R.string.block_copy)) { copy(json.optString("reply")) })
    }

    // ---- presentation maker ----

    private fun showDeck() {
        body.addView(note(getString(R.string.studio_deck_note)))
        val input = field(getString(R.string.studio_brief_hint))
        body.addView(input)

        val slidesInput = EditText(this).apply {
            setText("8")
            inputType = InputType.TYPE_CLASS_NUMBER
            textSize = 14f
            setTextColor(getColor(R.color.fg))
            setBackgroundColor(getColor(R.color.surface_raised))
            setPadding(dp(12), dp(10), dp(12), dp(10))
        }
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, 0, 0, dp(12))
        }
        row.addView(TextView(this).apply {
            text = getString(R.string.studio_deck_slides_label)
            textSize = 13f
            setTextColor(getColor(R.color.muted))
        })
        row.addView(slidesInput, LinearLayout.LayoutParams(dp(72), ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginStart = dp(10) })
        body.addView(row)

        val out = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        body.addView(action(getString(R.string.studio_deck_build)) {
            val brief = input.text.toString().trim()
            if (brief.isEmpty()) return@action
            val wanted = slidesInput.text.toString().toIntOrNull() ?: 8
            out.removeAllViews()
            out.addView(note(getString(R.string.studio_working)))
            worker.execute {
                val result = runCatching { Api.withSession(prefs) { Api.deckMake(brief, wanted) } }
                runOnUiThread { renderDeck(out, result) }
            }
        })
        body.addView(out)
    }

    private fun renderDeck(out: LinearLayout, result: Result<JSONObject>) {
        out.removeAllViews()
        val json = result.getOrNull()
        if (json == null) {
            out.addView(note(result.exceptionOrNull()?.message ?: getString(R.string.studio_failed)))
            return
        }
        val deck = json.optJSONObject("deck")
        if (deck == null) {
            out.addView(note(json.optString("error").ifBlank { getString(R.string.studio_failed) }))
            return
        }

        val head = card()
        head.addView(title(deck.optString("title")))
        val subtitle = deck.optString("subtitle")
        if (subtitle.isNotBlank()) head.addView(note(subtitle))
        val slides = deck.optJSONArray("slides") ?: JSONArray()
        head.addView(note(getString(R.string.studio_deck_count, slides.length())))
        out.addView(head)

        // The title slide, then one card per slide, in the order they will be presented.
        for (i in 0 until slides.length()) {
            val slide = slides.optJSONObject(i) ?: continue
            val box = card()
            box.addView(sectionLabel((i + 1).toString() + " / " + slides.length()))
            box.addView(title(slide.optString("title")))
            val bullets = slide.optJSONArray("bullets") ?: JSONArray()
            for (b in 0 until bullets.length()) {
                box.addView(selectable("•  " + bullets.optString(b)))
            }
            val notes = slide.optString("notes")
            if (notes.isNotBlank()) {
                box.addView(note(getString(R.string.studio_deck_say, notes)))
            }
            out.addView(box)
        }

        val dropped = deck.optInt("dropped", 0)
        if (dropped > 0) out.addView(note(getString(R.string.studio_deck_dropped, dropped)))

        if (json.optBoolean("canExportPdf", true)) {
            out.addView(action(getString(R.string.studio_deck_download)) {
                out.post { }
                worker.execute {
                    val bytes = runCatching { Api.withSession(prefs) { Api.deckPdf(deck) } }.getOrNull()
                    val safeName = (deck.optString("title").ifBlank { "deck" })
                        .replace(Regex("[^\\w\\u0600-\\u06FF -]"), "").trim().take(60).ifBlank { "deck" } + ".pdf"
                    if (bytes == null) {
                        runOnUiThread { toast(getString(R.string.studio_deck_no_pdf)) }
                    } else {
                        val saved = DeckSave.savePdf(this, bytes, safeName)
                        runOnUiThread {
                            toast(
                                if (saved.error != null) saved.error
                                else getString(R.string.studio_deck_saved, saved.path ?: safeName)
                            )
                        }
                    }
                }
            })
        } else {
            out.addView(note(getString(R.string.studio_deck_arabic_pdf)))
        }
    }

    // ---- design studio ----

    private fun showDesign() {
        body.addView(note(getString(R.string.studio_design_note)))
        val input = field(getString(R.string.studio_brief_hint))
        body.addView(input)
        val out = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        body.addView(action(getString(R.string.studio_run)) {
            val brief = input.text.toString().trim()
            if (brief.isEmpty()) return@action
            out.removeAllViews()
            out.addView(note(getString(R.string.studio_working)))
            worker.execute {
                val result = runCatching { Api.withSession(prefs) { Api.designMake(brief, language) } }
                runOnUiThread { renderDesign(out, result) }
            }
        })
        body.addView(out)
    }

    private fun renderDesign(out: LinearLayout, result: Result<JSONObject>) {
        out.removeAllViews()
        val json = result.getOrNull()
        if (json == null) {
            out.addView(note(result.exceptionOrNull()?.message ?: getString(R.string.studio_failed)))
            return
        }
        val palette = json.optJSONArray("palette") ?: JSONArray()
        if (palette.length() > 0) {
            out.addView(sectionLabel(getString(R.string.studio_palette)))
            for (i in 0 until palette.length()) {
                val swatch = palette.optJSONObject(i) ?: continue
                val hex = swatch.optString("hex")
                val row = LinearLayout(this).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                    setPadding(0, dp(4), 0, dp(4))
                }
                row.addView(View(this).apply {
                    background = rounded(parseColor(hex), 10)
                }, LinearLayout.LayoutParams(dp(28), dp(28)).apply { marginEnd = dp(12) })
                row.addView(TextView(this).apply {
                    text = swatch.optString("name").ifBlank { hex }
                    textSize = 14f
                    setTextColor(getColor(R.color.fg))
                }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
                row.addView(TextView(this).apply {
                    text = hex.uppercase()
                    textSize = 12.5f
                    typeface = Typeface.MONOSPACE
                    setTextColor(getColor(R.color.muted))
                })
                out.addView(row)
            }
        }
        val type = json.optJSONObject("type")
        if (type != null) {
            val head = type.optString("heading").trim()
            val text = type.optString("body").trim()
            if (head.isNotEmpty() || text.isNotEmpty()) {
                out.addView(sectionLabel(getString(R.string.studio_type)))
                out.addView(selectable(listOf(head, text).filter { it.isNotEmpty() }.joinToString("\n")))
            }
        }
        val notes = json.optString("notes").trim()
        if (notes.isNotEmpty()) {
            out.addView(sectionLabel(getString(R.string.studio_notes)))
            out.addView(selectable(notes))
        }
        val warnings = json.optJSONArray("warnings") ?: JSONArray()
        for (i in 0 until warnings.length()) {
            out.addView(note("⚠ ${warnings.optString(i)}"))
        }
    }

    // ---- small builders ----

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    private fun rounded(color: Int, radiusDp: Int): GradientDrawable =
        GradientDrawable().apply {
            setColor(color)
            cornerRadius = dp(radiusDp).toFloat()
        }

    private fun parseColor(hex: String): Int = try {
        android.graphics.Color.parseColor(hex)
    } catch (e: Exception) {
        getColor(R.color.muted)
    }

    private fun title(text: String): TextView = TextView(this).apply {
        this.text = text
        textSize = 15f
        setTextColor(getColor(R.color.fg))
        setPadding(0, dp(2), 0, dp(4))
    }

    private fun note(text: String): TextView = TextView(this).apply {
        this.text = text
        textSize = 12.5f
        setTextColor(getColor(R.color.muted))
        setPadding(0, dp(2), 0, dp(8))
    }

    private fun sectionLabel(text: String): TextView = TextView(this).apply {
        this.text = text
        textSize = 12f
        setTextColor(getColor(R.color.muted))
        setPadding(0, dp(12), 0, dp(6))
    }

    private fun selectable(text: String): TextView = TextView(this).apply {
        this.text = text
        textSize = 14f
        setTextColor(getColor(R.color.fg))
        setTextIsSelectable(true)
        setLineSpacing(dp(3).toFloat(), 1f)
        setPadding(0, dp(2), 0, dp(8))
    }

    private fun link(label: String, url: String): TextView = TextView(this).apply {
        text = label
        textSize = 13.5f
        setTextColor(getColor(R.color.fg))
        setPadding(0, dp(6), 0, dp(6))
        if (url.isNotBlank()) {
            setOnClickListener {
                runCatching { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
            }
        }
    }

    private fun card(): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(14), dp(12), dp(14), dp(12))
        background = rounded(getColor(R.color.surface_raised), 14)
        layoutParams = LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ).apply { bottomMargin = dp(10) }
    }

    private fun field(hint: String): EditText = EditText(this).apply {
        this.hint = hint
        textSize = 14f
        setTextColor(getColor(R.color.fg))
        setHintTextColor(getColor(R.color.muted))
        setBackgroundColor(getColor(R.color.surface_raised))
        setPadding(dp(12), dp(12), dp(12), dp(12))
        layoutParams = LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ).apply { bottomMargin = dp(10) }
    }

    private fun action(label: String, onClick: () -> Unit): TextView = TextView(this).apply {
        text = label
        textSize = 14f
        gravity = Gravity.CENTER
        setTextColor(getColor(R.color.fg))
        setPadding(dp(14), dp(12), dp(14), dp(12))
        background = rounded(getColor(R.color.surface_raised), 12)
        isClickable = true
        isFocusable = true
        layoutParams = LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ).apply { bottomMargin = dp(12) }
        setOnClickListener { onClick() }
    }

    private fun copy(text: String) {
        val clipboard = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        clipboard.setPrimaryClip(ClipData.newPlainText("Sora", text))
    }

    private fun toast(message: String) {
        Toast.makeText(this, message, Toast.LENGTH_SHORT).show()
    }
}
