package dev.soraai.sora

import android.net.Uri
import android.os.Bundle
import android.provider.OpenableColumns
import android.view.Gravity
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import org.json.JSONObject
import java.util.concurrent.Executors

/**
 * The site's security tools, natively: the header/HTTPS check and the port scan. Both call the same
 * worker routes the website uses, so the answer is the same answer, and both are honest about what
 * they cannot do (certificate expiry is not readable from a Worker, and the scan only runs against
 * hosts the worker is allowed to reach).
 */
class ToolsActivity : AppCompatActivity() {

    private lateinit var prefs: Prefs
    private val worker = Executors.newSingleThreadExecutor()
    private var docId: String? = null
    private var docStatus: TextView? = null

    private val pickDoc = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) loadDoc(uri)
    }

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
            setOnClickListener { finish() }
        }, LinearLayout.LayoutParams(dp(48), dp(48)))
        bar.addView(TextView(this).apply {
            text = getString(R.string.tools_title)
            textSize = 17f
            setTextColor(getColor(R.color.fg))
        }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        root.addView(bar)

        val body = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(16, 8, 16, 32)
        }
        root.addView(ScrollView(this).apply { addView(body) })

        // Grouped so the screen reads like a list: checks first, then the local tools, then data.
        body.addView(group(getString(R.string.tools_group_checks)))

        body.addView(section(getString(R.string.tools_site_check)))
        body.addView(note(getString(R.string.tools_site_check_note)))
        val domain = field(getString(R.string.tools_domain_hint))
        body.addView(domain)
        val siteOut = output()
        body.addView(action(getString(R.string.tools_run)) {
            runTool(siteOut, getString(R.string.tools_checking)) { Api.withSession(prefs) { Api.siteCheck(domain.text.toString().trim()) } }
        })
        body.addView(siteOut)

        body.addView(section(getString(R.string.tools_port_scan)))
        body.addView(note(getString(R.string.tools_port_scan_note)))
        val target = field(getString(R.string.tools_target_hint))
        body.addView(target)
        val ports = field(getString(R.string.tools_ports_hint))
        body.addView(ports)
        val scanOut = output()
        body.addView(action(getString(R.string.tools_run)) {
            runTool(scanOut, getString(R.string.tools_scanning)) {
                Api.withSession(prefs) {
                    Api.portScan(target.text.toString().trim(), ports.text.toString().trim())
                }
            }
        })
        body.addView(scanOut)

        body.addView(section(getString(R.string.tools_link)))
        body.addView(note(getString(R.string.tools_link_note)))
        val link = field(getString(R.string.tools_link_hint))
        body.addView(link)
        val linkOut = output()
        body.addView(action(getString(R.string.tools_run)) {
            runTool(linkOut, getString(R.string.tools_checking)) { Api.withSession(prefs) { Api.linkCheck(link.text.toString().trim()) } }
        })
        body.addView(linkOut)

        body.addView(section(getString(R.string.tools_vt)))
        body.addView(note(getString(R.string.tools_vt_note)))
        val hash = field(getString(R.string.tools_vt_hint))
        body.addView(hash)
        val vtOut = output()
        body.addView(action(getString(R.string.tools_run)) {
            runTool(vtOut, getString(R.string.tools_checking)) { Api.withSession(prefs) { Api.vtLookup(hash.text.toString().trim()) } }
        })
        body.addView(vtOut)

        body.addView(group(getString(R.string.tools_group_crypto)))
        body.addView(section(getString(R.string.crypto_title)))
        body.addView(note(getString(R.string.tools_crypto_note)))
        body.addView(action(getString(R.string.crypto_open)) {
            startActivity(android.content.Intent(this, CryptoActivity::class.java))
        })

        body.addView(group(getString(R.string.tools_group_vulns)))
        body.addView(section(getString(R.string.tools_cve)))
        body.addView(note(getString(R.string.tools_cve_note)))
        val cveOut = output()
        body.addView(action(getString(R.string.tools_load)) {
            runTool(cveOut, getString(R.string.tools_loading)) { Api.withSession(prefs) { Api.cveBoard() } }
        })
        body.addView(cveOut)

        body.addView(group(getString(R.string.tools_group_docs)))
        body.addView(section(getString(R.string.tools_doc)))
        body.addView(note(getString(R.string.tools_doc_note)))
        val status = note(getString(R.string.tools_doc_none))
        docStatus = status
        body.addView(status)
        body.addView(action(getString(R.string.tools_doc_pick)) {
            pickDoc.launch(arrayOf("text/*", "application/json"))
        })
        val question = field(getString(R.string.tools_doc_question))
        body.addView(question)
        val docOut = output()
        body.addView(action(getString(R.string.tools_doc_ask)) {
            val q = question.text.toString().trim()
            val id = docId
            if (q.length < 2) docOut.text = getString(R.string.tools_doc_needq)
            else if (id == null) docOut.text = getString(R.string.tools_doc_none)
            else runTool(docOut, getString(R.string.tools_checking)) { Api.withSession(prefs) { Api.askDoc(id, q) } }
        })
        body.addView(docOut)

        setContentView(root)
    }

    /** Runs a tool off the main thread and prints either the formatted answer or the server's reason. */
    private fun runTool(out: TextView, progress: String, call: () -> String) {
        out.text = progress
        worker.execute {
            val text = try {
                format(call())
            } catch (e: Exception) {
                e.message ?: getString(R.string.tools_failed)
            }
            runOnUiThread { out.text = text }
        }
    }

    private fun format(raw: String): String {
        val json = JSONObject(raw)
        if (json.has("items")) {
            val items = json.getJSONArray("items")
            val lines = StringBuilder()
            lines.append(getString(R.string.tools_score, json.optInt("score"), json.optInt("total"))).append("\n\n")
            for (i in 0 until items.length()) {
                val item = items.getJSONObject(i)
                val mark = if (item.optString("status") == "pass") "✓" else "✕"
                lines.append("$mark  ").append(item.optString("label")).append("\n")
                lines.append("     ").append(item.optString("value")).append("\n")
                val advice = item.optString("advice")
                if (advice.isNotEmpty()) lines.append("     ").append(advice).append("\n")
                lines.append("\n")
            }
            val note = json.optString("note")
            if (note.isNotEmpty()) lines.append(note)
            return lines.toString().trim()
        }
        if (json.has("answer")) {
            val answer = json.optString("answer")
            val note = json.optString("note")
            val excerpts = json.optJSONArray("excerpts")
            val sb = StringBuilder()
            if (answer.isNotBlank()) sb.append(answer)
            if (note.isNotBlank()) {
                if (sb.isNotEmpty()) sb.append("\n\n")
                sb.append(note)
            }
            if (answer.isBlank() && excerpts != null) {
                for (i in 0 until minOf(2, excerpts.length())) {
                    val one = excerpts.getJSONObject(i).optString("text")
                    if (one.isNotBlank()) sb.append("\n\n").append(one)
                }
            }
            return sb.toString().trim().ifBlank { getString(R.string.tools_failed) }
        }
        if (json.has("chain") || json.has("final")) {
            val lines = StringBuilder()
            val chain = json.optJSONArray("chain")
            if (chain != null && chain.length() > 0) {
                for (i in 0 until chain.length()) {
                    val hop = chain.getJSONObject(i)
                    lines.append(hop.optInt("status")).append("  ").append(hop.optString("url")).append("\n")
                }
                lines.append("\n")
            }
            lines.append(getString(R.string.tools_link_final, json.optString("final"))).append("\n")
            val err = json.optString("error")
            if (err.isNotEmpty()) lines.append(err)
            else lines.append(getString(R.string.tools_link_ok, json.optBoolean("ok")))
            return lines.toString().trim()
        }
        if (json.has("configured")) {
            if (!json.optBoolean("configured")) return getString(R.string.tools_vt_unconfigured)
            if (!json.optBoolean("found")) return getString(R.string.tools_vt_notfound, json.optString("hash"))
            return getString(
                R.string.tools_vt_result,
                json.optString("hash"),
                json.optInt("malicious"),
                json.optInt("suspicious"),
                json.optInt("harmless"),
                json.optInt("engines")
            )
        }
        val items = json.optJSONArray("items")
        if (items != null) {
            val lines = StringBuilder()
            for (i in 0 until items.length()) {
                val item = items.getJSONObject(i)
                val score = if (item.isNull("score")) "—" else item.optDouble("score").toString()
                lines.append(item.optString("id")).append("  ·  ").append(item.optString("severity")).append("  ").append(score).append("\n")
                lines.append("     ").append(item.optString("published")).append("\n")
                lines.append("     ").append(item.optString("title")).append("\n\n")
            }
            if (lines.isEmpty()) return getString(R.string.tools_nothing)
            return lines.toString().trim()
        }
        val open = json.optJSONArray("open_ports")
        if (open != null) {
            val head = getString(
                R.string.tools_scan_summary,
                json.optString("target"),
                json.optString("ip"),
                json.optInt("open_count"),
                json.optInt("scanned_ports")
            )
            if (open.length() == 0) return head + "\n\n" + getString(R.string.tools_no_open_ports)
            val lines = StringBuilder(head).append("\n\n")
            for (i in 0 until open.length()) {
                val entry = open.getJSONObject(i)
                lines.append(entry.optInt("port")).append("   ").append(entry.optString("service").ifBlank { "open" }).append("\n")
            }
            return lines.toString().trim()
        }
        return raw.take(4000)
    }

    /** A group heading: the four clusters of this screen, in the order they are listed. */
    private fun group(title: String): TextView = TextView(this).apply {
        text = title
        textSize = 15f
        setTypeface(typeface, android.graphics.Typeface.BOLD)
        setTextColor(getColor(R.color.fg))
        setPadding(8, 32, 8, 4)
    }

    private fun section(title: String): TextView = TextView(this).apply {
        text = title
        textSize = 12f
        setTextColor(getColor(R.color.muted))
        setPadding(8, 24, 8, 8)
    }

    private fun note(body: String): TextView = TextView(this).apply {
        text = body
        textSize = 12f
        setTextColor(getColor(R.color.muted))
        setPadding(8, 0, 8, 10)
    }

    private fun field(hint: String): EditText = EditText(this).apply {
        this.hint = hint
        textSize = 15f
        setSingleLine(true)
        setTextColor(getColor(R.color.fg))
        setHintTextColor(getColor(R.color.muted))
        setPadding(dp(14), dp(12), dp(14), dp(12))
        background = androidx.appcompat.content.res.AppCompatResources.getDrawable(
            this@ToolsActivity, R.drawable.card_bg
        )
        layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
            bottomMargin = dp(8)
        }
    }

    private fun action(label: String, run: () -> Unit): Button = Button(this).apply {
        text = label
        textSize = 14f
        setOnClickListener { run() }
        layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
            topMargin = dp(4)
            bottomMargin = dp(8)
        }
    }

    private fun output(): TextView = TextView(this).apply {
        textSize = 13f
        setTextColor(getColor(R.color.fg))
        setTextIsSelectable(true)
        typeface = android.graphics.Typeface.MONOSPACE
        setPadding(dp(14), dp(12), dp(14), dp(12))
        background = androidx.appcompat.content.res.AppCompatResources.getDrawable(
            this@ToolsActivity, R.drawable.card_bg
        )
        layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
    }

    override fun onDestroy() {
        worker.shutdownNow()
        super.onDestroy()
    }

    /** Reads the picked text file and stores it on the server, so questions can be asked of it. */
    private fun loadDoc(uri: Uri) {
        docStatus?.text = getString(R.string.tools_doc_reading)
        worker.execute {
            try {
                val text = contentResolver.openInputStream(uri)?.use { it.readBytes().toString(Charsets.UTF_8) } ?: ""
                if (text.trim().length < 200) throw IllegalStateException(getString(R.string.tools_doc_short))
                var name = "document.txt"
                contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
                    if (c.moveToFirst()) name = c.getString(0) ?: name
                }
                val id = Api.withSession(prefs) { Api.ingestDoc(name, text) }
                if (id.isBlank()) throw IllegalStateException(getString(R.string.tools_failed))
                docId = id
                runOnUiThread { docStatus?.text = getString(R.string.tools_doc_ready, name, text.length) }
            } catch (e: Exception) {
                runOnUiThread { docStatus?.text = e.message ?: getString(R.string.tools_failed) }
            }
        }
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()
}
