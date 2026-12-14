package dev.soraai.sora

import android.os.Bundle
import android.view.Gravity
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.Executors

/**
 * The site's owner panel, natively: every account with its join date, last seen, today's chat and
 * image counts, and the same suspend/restore action the page's button posts. The gate is the server's
 * own owner check, so a non-owner account sees the refusal instead of a list.
 */
class AdminActivity : AppCompatActivity() {

    private lateinit var prefs: Prefs
    private val worker = Executors.newSingleThreadExecutor()
    private lateinit var body: LinearLayout
    private val day = SimpleDateFormat("d MMM yyyy", Locale.getDefault())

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
            setImageResource(R.drawable.ic_arrow_back)
            setColorFilter(getColor(R.color.fg))
            setOnClickListener { finish() }
        }, LinearLayout.LayoutParams(dp(48), dp(48)))
        bar.addView(TextView(this).apply {
            text = getString(R.string.admin_title)
            textSize = 17f
            setTextColor(getColor(R.color.fg))
        }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        root.addView(bar)

        body = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(16, 8, 16, 32)
        }
        root.addView(ScrollView(this).apply { addView(body) })
        setContentView(root)
        load()
    }

    private fun load() {
        body.removeAllViews()
        body.addView(note(getString(R.string.admin_note)))
        // Promote by email, the same box the site's panel has: type an account, pick the role. The
        // server decides whether it is allowed, so the app never has to know who the owner is.
        body.addView(LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            val field = EditText(this@AdminActivity).apply {
                hint = getString(R.string.admin_promote_hint)
                inputType = android.text.InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS
                setSingleLine(true)
                textSize = 14f
            }
            addView(field, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
            addView(Button(this@AdminActivity).apply {
                text = getString(R.string.admin_promote_apply)
                textSize = 13f
                setOnClickListener {
                    val email = field.text.toString().trim()
                    if (email.isNotBlank()) applyRole(email, "", "admin", email)
                }
            })
        })
        val status = note(getString(R.string.admin_loading))
        body.addView(status)
        worker.execute {
            val text = try {
                Api.withSession(prefs) { Api.adminAccounts() }
            } catch (e: Exception) {
                runOnUiThread { status.text = e.message ?: getString(R.string.tools_failed) }
                return@execute
            }
            runOnUiThread {
                status.visibility = android.view.View.GONE
                render(JSONObject(text))
            }
        }
    }

    private fun render(json: JSONObject) {
        val items = json.optJSONArray("items")
        if (items == null || items.length() == 0) {
            body.addView(note(getString(R.string.admin_empty)))
            return
        }
        body.addView(note(getString(R.string.admin_total, items.length())))
        for (i in 0 until items.length()) {
            val u = items.getJSONObject(i)
            val card = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                setBackgroundResource(R.drawable.card_bg)
                setPadding(dp(14), dp(12), dp(14), dp(12))
            }
            val suspended = u.optInt("suspended") == 1
            val title = u.optString("email") + if (u.optInt("is_admin") == 1) "  " + getString(R.string.admin_owner_tag) else ""
            card.addView(TextView(this).apply {
                text = title
                textSize = 15f
                setTextColor(getColor(R.color.fg))
                setTypeface(typeface, android.graphics.Typeface.BOLD)
            })
            card.addView(note(getString(R.string.admin_joined, stamp(u.optLong("created_at")))))
            card.addView(note(getString(R.string.admin_seen, stamp(u.optLong("last_seen")))))
            card.addView(note(getString(R.string.admin_today, u.optInt("chat"), u.optInt("image"))))
            card.addView(note(getString(if (suspended) R.string.admin_status_suspended else R.string.admin_status_active)))
            val isAdmin = u.optInt("is_admin") == 1
            val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
            row.addView(Button(this).apply {
                text = getString(if (suspended) R.string.admin_restore else R.string.admin_suspend)
                textSize = 14f
                setOnClickListener { confirm(u.optString("uid"), suspended, u.optString("email")) }
            })
            row.addView(Button(this).apply {
                text = getString(if (isAdmin) R.string.admin_role_remove else R.string.admin_role_make)
                textSize = 14f
                setOnClickListener {
                    applyRole(u.optString("email"), u.optString("uid"), if (isAdmin) "user" else "admin", u.optString("email"))
                }
            })
            card.addView(row)
            body.addView(card, LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply { bottomMargin = dp(10) })
        }
    }

    private fun confirm(uid: String, suspended: Boolean, email: String) {
        val message = getString(if (suspended) R.string.admin_confirm_restore else R.string.admin_confirm_suspend, email)
        AlertDialog.Builder(this)
            .setMessage(message)
            .setPositiveButton(getString(if (suspended) R.string.admin_restore else R.string.admin_suspend)) { _, _ ->
                worker.execute {
                    try {
                        Api.withSession(prefs) { Api.adminSetSuspended(uid, !suspended) }
                        runOnUiThread { load() }
                    } catch (e: Exception) {
                        runOnUiThread { statusToast(e.message ?: getString(R.string.tools_failed)) }
                    }
                }
            }
            .setNegativeButton(android.R.string.cancel, null)
            .show()
    }

    /** Confirms, then asks the server to change the role. Every refusal comes back from the server. */
    private fun applyRole(email: String, uid: String, role: String, label: String) {
        AlertDialog.Builder(this)
            .setMessage(getString(R.string.admin_role_confirm, label))
            .setPositiveButton(getString(if (role == "admin") R.string.admin_role_make else R.string.admin_role_remove)) { _, _ ->
                worker.execute {
                    try {
                        Api.withSession(prefs) { Api.adminSetRole(email, uid, role) }
                        runOnUiThread { load() }
                    } catch (e: Exception) {
                        runOnUiThread { statusToast(e.message ?: getString(R.string.tools_failed)) }
                    }
                }
            }
            .setNegativeButton(android.R.string.cancel, null)
            .show()
    }

    private fun statusToast(text: String) {
        android.widget.Toast.makeText(this, text, android.widget.Toast.LENGTH_LONG).show()
    }

    private fun stamp(seconds: Long): String = if (seconds <= 0) "—" else day.format(Date(seconds * 1000L))

    private fun note(text: String): TextView = TextView(this).apply {
        this.text = text
        textSize = 12.5f
        setTextColor(getColor(R.color.muted))
        setPadding(4, 4, 4, 6)
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()
}
