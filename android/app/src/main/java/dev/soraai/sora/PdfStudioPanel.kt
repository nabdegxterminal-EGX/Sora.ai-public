package dev.soraai.sora

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.net.Uri
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import org.json.JSONObject
import java.util.concurrent.Executors

/**
 * The PDF tab on the phone. Pick a PDF, it is read here, only the page text goes to the server, and
 * the answer names its pages. The same limits as the site, said before the file is picked.
 *
 * A scanned PDF has no text to pull out. It is not read here yet, and the screen says so plainly
 * instead of sending an empty document.
 */
class PdfStudioPanel(
    private val activity: AppCompatActivity,
    private val prefs: Prefs,
    private val onPick: () -> Unit,
) {
    private val io = Executors.newSingleThreadExecutor()
    private val main = android.os.Handler(android.os.Looper.getMainLooper())

    private val root = LinearLayout(activity).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(12), 0, dp(12), dp(16))
    }
    private val listBox = LinearLayout(activity).apply { orientation = LinearLayout.VERTICAL }
    private val status = text(12f, R.color.muted)
    private val answerView = text(13.5f, R.color.fg).apply { visibility = View.GONE }
    private val pagesView = text(12f, R.color.muted).apply { visibility = View.GONE }
    private val summaryView = text(13.5f, R.color.fg).apply { visibility = View.GONE }
    private val askField = EditText(activity).apply {
        hint = activity.getString(R.string.pdf_ask_hint)
        textSize = 14f
        setSingleLine()
    }

    private var activeId = ""
    private var activeName = ""
    private var summaryText = ""
    private var busy = false

    init {
        root.addView(text(14f, R.color.fg).apply { text = activity.getString(R.string.pdf_open_title) })
        root.addView(text(12.5f, R.color.muted).apply {
            text = activity.getString(R.string.pdf_open_body)
            setPadding(0, dp(4), 0, dp(10))
        })
        root.addView(button(activity.getString(R.string.pdf_choose)) { onPick() })
        root.addView(listBox)
        root.addView(askField, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(10) })
        root.addView(button(activity.getString(R.string.pdf_ask)) { ask() })
        root.addView(button(activity.getString(R.string.pdf_summarise)) { summarise() })
        root.addView(status)
        root.addView(answerView)
        root.addView(pagesView)
        root.addView(summaryView)
    }

    fun view(): View = root

    fun refresh() {
        io.execute {
            val result = runCatching { Api.withSession(prefs) { Api.pdfDocs() } }
            main.post {
                result.onSuccess { body ->
                    val docs = JSONObject(body).optJSONArray("docs")
                    listBox.removeAllViews()
                    if (docs == null || docs.length() == 0) {
                        listBox.addView(text(12.5f, R.color.muted).apply { text = activity.getString(R.string.pdf_none) })
                        return@onSuccess
                    }
                    for (i in 0 until docs.length()) {
                        val doc = docs.getJSONObject(i)
                        val id = doc.optString("id")
                        val name = doc.optString("name")
                        val pages = doc.optInt("pages")
                        val row = LinearLayout(activity).apply { orientation = LinearLayout.HORIZONTAL; setPadding(0, dp(6), 0, dp(6)) }
                        row.addView(text(12.5f, if (id == activeId) R.color.fg else R.color.muted).apply {
                            text = activity.getString(R.string.pdf_row, name, pages)
                            setOnClickListener { activeId = id; activeName = name; clearAnswer(); refresh() }
                        }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
                        row.addView(text(12.5f, R.color.muted).apply {
                            text = activity.getString(R.string.pdf_delete)
                            setPadding(dp(10), 0, 0, 0)
                            setOnClickListener { remove(id) }
                        })
                        listBox.addView(row)
                    }
                    if (activeId.isBlank()) {
                        activeId = docs.getJSONObject(0).optString("id")
                        activeName = docs.getJSONObject(0).optString("name")
                    }
                }
                result.onFailure { status.text = it.message ?: activity.getString(R.string.error_generic) }
            }
        }
    }

    /** Reads the picked file here, then sends only its text. */
    fun open(uri: Uri) {
        if (busy) return
        busy = true
        status.text = activity.getString(R.string.pdf_reading)
        io.execute {
            val read = runCatching {
                activity.contentResolver.openInputStream(uri)?.use { PdfText.read(activity, it) }
            }
            main.post {
                val got = read.getOrNull()
                if (got == null) {
                    busy = false
                    status.text = activity.getString(R.string.pdf_could_not_read)
                    return@post
                }
                if (got.scanned) {
                    busy = false
                    status.text = activity.getString(R.string.pdf_scanned)
                    return@post
                }
                val name = queryName(uri)
                status.text = activity.getString(R.string.pdf_sending)
                io.execute {
                    val saved = runCatching { Api.withSession(prefs) { Api.pdfIngest(name, got.pages) } }
                    main.post {
                        busy = false
                        saved.onSuccess { id ->
                            activeId = id
                            activeName = name
                            status.text = activity.getString(R.string.pdf_ready, got.pageCount)
                            clearAnswer()
                            refresh()
                        }
                        saved.onFailure { status.text = it.message ?: activity.getString(R.string.error_generic) }
                    }
                }
            }
        }
    }

    private fun ask() {
        val question = askField.text.toString().trim()
        if (activeId.isBlank() || question.length < 2 || busy) return
        busy = true
        status.text = activity.getString(R.string.pdf_thinking)
        io.execute {
            val result = runCatching { Api.withSession(prefs) { Api.pdfAsk(activeId, question) } }
            main.post {
                busy = false
                status.text = ""
                result.onSuccess { body ->
                    val json = JSONObject(body)
                    val answer = json.optString("answer")
                    val note = json.optString("note")
                    answerView.text = if (answer.isNotBlank()) plain(answer) else note
                    answerView.visibility = if (answerView.text.isNullOrBlank()) View.GONE else View.VISIBLE
                    val pages = json.optJSONArray("pages")
                    val line = if (pages == null || pages.length() == 0) "" else buildString {
                        append(activity.getString(R.string.pdf_pages))
                        append(' ')
                        for (i in 0 until pages.length()) {
                            if (i > 0) append(", ")
                            append(pages.optInt(i))
                        }
                    }
                    pagesView.text = line
                    pagesView.visibility = if (line.isBlank()) View.GONE else View.VISIBLE
                }
                result.onFailure { status.text = it.message ?: activity.getString(R.string.error_generic) }
            }
        }
    }

    private fun summarise() {
        if (activeId.isBlank() || busy) return
        busy = true
        status.text = activity.getString(R.string.pdf_thinking)
        io.execute {
            val result = runCatching { Api.withSession(prefs) { Api.pdfSummary(activeId, if (arabicUi()) "ar" else "en") } }
            main.post {
                busy = false
                status.text = ""
                result.onSuccess { body ->
                    summaryText = plain(JSONObject(body).optString("summary"))
                    summaryView.text = summaryText
                    summaryView.visibility = if (summaryText.isBlank()) View.GONE else View.VISIBLE
                    if (summaryText.isNotBlank()) {
                        val copy = text(12f, R.color.muted).apply {
                            text = activity.getString(R.string.pdf_copy)
                            setPadding(0, dp(6), 0, 0)
                            setOnClickListener {
                                val clip = activity.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                                clip.setPrimaryClip(ClipData.newPlainText("Sora summary", summaryText))
                                text = activity.getString(R.string.pdf_copied)
                            }
                        }
                        root.addView(copy)
                    }
                }
                result.onFailure { status.text = it.message ?: activity.getString(R.string.error_generic) }
            }
        }
    }

    private fun remove(id: String) {
        io.execute {
            val result = runCatching { Api.withSession(prefs) { Api.pdfDelete(id) } }
            main.post {
                result.onSuccess {
                    if (activeId == id) { activeId = ""; activeName = ""; clearAnswer() }
                    refresh()
                }
                result.onFailure { status.text = it.message ?: activity.getString(R.string.error_generic) }
            }
        }
    }

    private fun clearAnswer() {
        answerView.visibility = View.GONE
        pagesView.visibility = View.GONE
        summaryView.visibility = View.GONE
    }

    private fun queryName(uri: Uri): String {
        val cursor = activity.contentResolver.query(uri, null, null, null, null)
        cursor?.use {
            val index = it.getColumnIndex(android.provider.OpenableColumns.DISPLAY_NAME)
            if (index >= 0 && it.moveToFirst()) return it.getString(index)
        }
        return "document.pdf"
    }

    private fun plain(text: String): String =
        text.replace(Regex("\\*\\*(.+?)\\*\\*"), "$1").replace(Regex("^#{1,6}\\s*", RegexOption.MULTILINE), "")

    private fun text(size: Float, color: Int) = TextView(activity).apply {
        textSize = size
        setTextColor(activity.getColor(color))
        setLineSpacing(0f, 1.15f)
        setPadding(0, dp(4), 0, dp(4))
    }

    private fun button(label: String, onClick: () -> Unit) = TextView(activity).apply {
        text = label
        textSize = 13f
        gravity = Gravity.CENTER
        setPadding(dp(18), dp(10), dp(18), dp(10))
        setBackgroundResource(R.drawable.pill_grey)
        setTextColor(activity.getColor(R.color.fg))
        setOnClickListener { onClick() }
        layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(8) }
    }

    // The same rule the rest of the app uses: the stored choice, or the phone's own language.
    private fun arabicUi(): Boolean {
        val stored = prefs.appLanguage
        if (stored.isNotBlank()) return stored.startsWith("ar")
        return activity.resources.configuration.locales.get(0)?.language?.startsWith("ar") == true
    }

    private fun dp(value: Int): Int = (value * activity.resources.displayMetrics.density).toInt()
}
