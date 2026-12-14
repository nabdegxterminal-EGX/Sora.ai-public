package dev.soraai.sora

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.view.Gravity
import android.view.ViewGroup
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.app.AppCompatDelegate
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.os.LocaleListCompat
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/**
 * Settings, as a screen rather than a doorway: grouped sections with headers, every row carrying a
 * leading icon and a trailing value or chevron, and every row wired to something the app really does.
 */
class SettingsActivity : AppCompatActivity() {

    private lateinit var prefs: Prefs
    private val worker = Executors.newSingleThreadExecutor()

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
            text = getString(R.string.settings_title)
            textSize = 17f
            setTextColor(getColor(R.color.fg))
        }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        root.addView(bar)

        val body = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(16, 4, 16, 32)
        }
        root.addView(ScrollView(this).apply { addView(body) })

        buildSections(body)
        setContentView(root)
    }

    private fun buildSections(body: LinearLayout) {
        // ---- Account: who is signed in, nothing to tap ----
        body.addView(accountCard())

        // ---- App ----
        body.addView(section(getString(R.string.settings_app)))
        body.addView(group(listOf(
            row(R.drawable.ic_gear, getString(R.string.settings_appearance), appearanceLabel()) {
                startActivity(Intent(this, AppearanceActivity::class.java))
            },
            row(R.drawable.ic_globe, getString(R.string.settings_app_language), languageLabel()) {
                val next = if (isArabic()) "en" else "ar"
                prefs.appLanguage = next
                AppCompatDelegate.setApplicationLocales(LocaleListCompat.forLanguageTags(next))
                recreate()
            },
            row(R.drawable.ic_star, getString(R.string.settings_default_mode), modeLabel()) { chooseDefaultMode() },
            row(
                R.drawable.ic_globe,
                getString(R.string.settings_web_search),
                if (prefs.webSearch) getString(R.string.settings_on) else getString(R.string.settings_off)
            ) {
                prefs.webSearch = !prefs.webSearch
                recreate()
            }
        )))

        // ---- Data and info: only what this app really keeps or can really do ----
        body.addView(section(getString(R.string.settings_data)))
        body.addView(group(listOf(
            row(R.drawable.ic_trash, getString(R.string.settings_clear_chats), "") { confirmClearChats() },
            row(R.drawable.ic_image, getString(R.string.settings_clear_cache), cacheSize()) { clearCache() },
            row(R.drawable.ic_mic, getString(R.string.settings_voice), micLabel()) { askForMic() },
            row(R.drawable.ic_arrow_up, getString(R.string.settings_check_updates), "") { checkUpdates() }
        )))

        // ---- Owner panel: only the owner sees it, the same gate the site's /admin page uses ----
        val adminSection = section(getString(R.string.admin_section))
        val adminGroup = group(listOf(
            row(R.drawable.ic_shield, getString(R.string.admin_title), "") {
                startActivity(Intent(this, AdminActivity::class.java))
            }
        ))
        adminSection.visibility = android.view.View.GONE
        adminGroup.visibility = android.view.View.GONE
        body.addView(adminSection)
        body.addView(adminGroup)
        worker.execute {
            val owner = runCatching { Api.withSession(prefs) { Api.isOwner() } }.getOrDefault(false)
            if (!owner) return@execute
            runOnUiThread {
                adminSection.visibility = android.view.View.VISIBLE
                adminGroup.visibility = android.view.View.VISIBLE
            }
        }

        // ---- Report ----
        body.addView(group(listOf(
            row(R.drawable.ic_followup, getString(R.string.settings_report), "") {
                startActivity(Intent(this, FeedbackActivity::class.java))
            }
        )))

        // ---- Sign out, in red ----
        body.addView(group(listOf(
            row(R.drawable.ic_logout, getString(R.string.settings_sign_out), "", danger = true) { confirmSignOut() }
        )))

        // ---- Version, centred at the bottom like the reference ----
        body.addView(TextView(this).apply {
            text = getString(R.string.settings_version_footer, BuildConfig.VERSION_NAME) + "  ·  " + BuildConfig.VERSION_CODE
            textSize = 12f
            gravity = Gravity.CENTER_HORIZONTAL
            setTextColor(getColor(R.color.muted))
            setPadding(0, dp(28), 0, dp(8))
        })
    }

    /** The signed-in account: avatar, name and email, in the card style of the rest of the screen. */
    private fun accountCard(): LinearLayout {
        val card = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(16, 16, 16, 16)
            setBackgroundResource(R.drawable.card_bg)
        }
        card.addView(TextView(this).apply {
            text = accountName().take(1).uppercase()
            textSize = 18f
            gravity = Gravity.CENTER
            setTextColor(getColor(R.color.fg))
            setBackgroundResource(R.drawable.circle_soft)
        }, LinearLayout.LayoutParams(dp(44), dp(44)).apply { marginEnd = dp(14) })
        val names = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        names.addView(TextView(this).apply {
            text = accountName()
            textSize = 16f
            setTextColor(getColor(R.color.fg))
        })
        names.addView(TextView(this).apply {
            text = prefs.email
            textSize = 13f
            setTextColor(getColor(R.color.muted))
            setPadding(0, dp(2), 0, 0)
        })
        card.addView(names, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        card.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        return card
    }

    private fun confirmSignOut() {
        AlertDialog.Builder(this)
            .setMessage(getString(R.string.settings_sign_out_confirm))
            .setPositiveButton(getString(R.string.settings_sign_out)) { _, _ -> signOut() }
            .setNegativeButton(android.R.string.cancel, null)
            .show()
    }

    private fun confirmClearChats() {
        AlertDialog.Builder(this)
            .setMessage(getString(R.string.settings_clear_confirm))
            .setPositiveButton(getString(R.string.settings_clear_yes)) { _, _ -> clearChats() }
            .setNegativeButton(android.R.string.cancel, null)
            .show()
    }

    private fun showLicences() {
        AlertDialog.Builder(this)
            .setTitle(getString(R.string.settings_licences))
            .setMessage(getString(R.string.settings_licences_body))
            .setPositiveButton(android.R.string.ok, null)
            .show()
    }

    private fun mailUs() {
        try {
            startActivity(Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:support@example.com?subject=Sora%20problem")))
        } catch (e: Exception) {
            toast(getString(R.string.settings_no_email_app))
        }
    }

    // ---------- the rows ----------

    private fun section(title: String): TextView = TextView(this).apply {
        text = if (isArabic()) title else title.uppercase()
        textSize = 11f
        letterSpacing = 0.08f
        setTextColor(getColor(R.color.muted))
        setPadding(8, 24, 8, 8)
    }

    private fun row(
        icon: Int,
        label: String,
        value: String,
        danger: Boolean = false,
        action: () -> Unit
    ): LinearLayout {
        val line = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setMinimumHeight(dp(52))
            setPadding(16, 12, 16, 12)
            background = selectableBackground()
            setOnClickListener { action() }
        }
        line.addView(ImageView(this).apply {
            setImageResource(icon)
            setColorFilter(if (danger) getColor(R.color.danger) else getColor(R.color.muted))
        }, LinearLayout.LayoutParams(dp(19), dp(19)).apply { marginEnd = dp(12) })
        line.addView(TextView(this).apply {
            text = label
            textSize = 15f
            setTextColor(if (danger) getColor(R.color.danger) else getColor(R.color.fg))
        }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        if (value.isNotEmpty()) {
            line.addView(TextView(this).apply {
                text = value
                textSize = 13f
                setTextColor(getColor(R.color.muted))
                setPadding(0, 0, dp(8), 0)
            })
        }
        line.addView(ImageView(this).apply {
            setImageResource(R.drawable.ic_chevrons_right)
            setColorFilter(getColor(R.color.muted))
            alpha = 0.7f
        }, LinearLayout.LayoutParams(dp(14), dp(14)))
        line.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        return line
    }

    /** One rounded card holding a section's rows, with a hairline between them. */
    private fun group(rows: List<LinearLayout>): LinearLayout {
        val card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundResource(R.drawable.card_bg)
            clipToOutline = true
            outlineProvider = object : android.view.ViewOutlineProvider() {
                override fun getOutline(view: android.view.View, outline: android.graphics.Outline) {
                    outline.setRoundRect(0, 0, view.width, view.height, dp(16).toFloat())
                }
            }
        }
        rows.forEachIndexed { index, row ->
            if (index > 0) {
                card.addView(android.view.View(this).apply {
                    setBackgroundColor(if (isDarkTheme()) 0x1FFFFFFF else 0x14000000)
                }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 1))
            }
            card.addView(row)
        }
        val params = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        card.layoutParams = params
        return card
    }

    private fun selectableBackground(): android.graphics.drawable.Drawable? =
        androidx.appcompat.content.res.AppCompatResources.getDrawable(this, android.R.drawable.list_selector_background)

    private fun isDarkTheme(): Boolean {
        val mask = resources.configuration.uiMode and android.content.res.Configuration.UI_MODE_NIGHT_MASK
        return mask == android.content.res.Configuration.UI_MODE_NIGHT_YES
    }

    // ---------- values ----------

    private fun accountName(): String {
        val email = prefs.email
        return email.substringBefore('@').ifBlank { getString(R.string.settings_account) }
    }

    private fun appearanceLabel(): String = when (prefs.themeMode) {
        "light" -> getString(R.string.appearance_light)
        "dark" -> getString(R.string.appearance_dark)
        else -> getString(R.string.appearance_system)
    }

    private fun languageLabel(): String =
        if (isArabic()) getString(R.string.settings_language_ar) else getString(R.string.settings_language_en)

    private fun modeLabel(): String = when (prefs.modelMode) {
        "expert" -> getString(R.string.mode_expert)
        "auto" -> getString(R.string.mode_auto)
        else -> getString(R.string.mode_fast)
    }

    private fun micLabel(): String =
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED)
            getString(R.string.settings_voice_ready) else getString(R.string.settings_voice_no_permission)

    private fun cacheSize(): String {
        val bytes = cacheRoots().sumOf { dirSize(it) }
        if (bytes <= 0L) return getString(R.string.settings_cache_empty)
        val kb = bytes / 1024
        return if (kb < 1024) "$kb KB" else String.format("%.1f MB", kb / 1024.0)
    }

    private fun cacheRoots(): List<File> = listOfNotNull(
        File(cacheDir, "shared"),
        File(cacheDir, "sora-capture.jpg")
    )

    private fun dirSize(file: File): Long =
        if (!file.exists()) 0L
        else if (file.isFile) file.length()
        else (file.listFiles() ?: emptyArray()).sumOf { dirSize(it) }

    // ---------- actions ----------

    private fun chooseDefaultMode() {
        val modes = arrayOf(
            getString(R.string.mode_expert) to "expert",
            getString(R.string.mode_fast) to "fast",
            getString(R.string.mode_auto) to "auto"
        )
        val labels = modes.map { it.first }.toTypedArray()
        val current = modes.indexOfFirst { it.second == prefs.modelMode }.coerceAtLeast(0)
        AlertDialog.Builder(this)
            .setTitle(getString(R.string.settings_default_mode))
            .setSingleChoiceItems(labels, current) { dialog, which ->
                val id = modes[which].second
                prefs.modelMode = id
                prefs.fastMode = id == "fast" || id == "auto"
                dialog.dismiss()
                recreate()
            }
            .setNegativeButton(android.R.string.cancel, null)
            .show()
    }

    private fun askForMic() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            toast(getString(R.string.settings_voice_ready))
            return
        }
        ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.RECORD_AUDIO), REQ_MIC)
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == REQ_MIC) recreate()
    }

    private fun clearCache() {
        cacheRoots().forEach { root ->
            runCatching {
                if (root.isDirectory) root.listFiles()?.forEach { it.deleteRecursively() } else root.delete()
            }
        }
        toast(getString(R.string.settings_cache_cleared))
        recreate()
    }

    private fun clearChats() {
        toast(getString(R.string.settings_clear_yes))
        worker.execute {
            val removed = runCatching {
                Api.withSession(prefs) { Api.chats() }.forEach { ref ->
                    runCatching { Api.withSession(prefs) { Api.deleteChat(ref.id) } }
                }
            }
            runOnUiThread {
                if (removed.isSuccess) toast(getString(R.string.settings_chats_cleared))
                else toast(getString(R.string.settings_update_failed))
            }
        }
    }

    private fun checkUpdates() {
        toast(getString(R.string.settings_check_updates))
        worker.execute {
            val message = runCatching {
                val conn = (URL(Api.BASE + "/sora-apk.json").openConnection() as HttpURLConnection).apply {
                    connectTimeout = 15000
                    readTimeout = 15000
                }
                val text = conn.inputStream.bufferedReader().use { it.readText() }
                conn.disconnect()
                val json = JSONObject(text)
                val latest = json.optInt("versionCode", 0)
                val name = json.optString("version").ifBlank { "?" }
                // A manifest that does not name a build cannot be compared against, and saying "you are
                // current" then would be a guess dressed up as an answer. This is the bug he hit: the
                // site still published 2.9.17 while a newer APK existed.
                when {
                    latest <= 0 -> getString(R.string.settings_update_unpublished)
                    latest > BuildConfig.VERSION_CODE -> getString(R.string.settings_update_available, name)
                    else -> getString(R.string.settings_up_to_date, name)
                }
            }.getOrElse { getString(R.string.settings_update_failed) }
            runOnUiThread { toast(message) }
        }
    }

    private fun signOut() {
        // Take the cookie first, then leave at once: the revocation is the same /logout the site
        // uses, and it runs off the main thread so a slow network never holds the screen.
        val cookie = Api.sessionCookieSnapshot()
        // The conversations, the images and the cached files belong to the account that is leaving.
        LocalData.wipe(this)
        prefs.clear()
        Api.invalidateSession()
        Thread { Api.revokeSession(cookie) }.start()
        startActivity(Intent(this, LoginActivity::class.java))
        finish()
    }

    private fun openUrl(url: String) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
        } catch (e: Exception) {
            toast(getString(R.string.settings_no_browser))
        }
    }

    override fun onDestroy() {
        worker.shutdownNow()
        super.onDestroy()
    }

    private fun isArabic(): Boolean =
        AppCompatDelegate.getApplicationLocales().toLanguageTags().startsWith("ar")

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    private fun toast(text: String) {
        android.widget.Toast.makeText(this, text, android.widget.Toast.LENGTH_LONG).show()
    }

    private companion object { const val REQ_MIC = 71 }
}
