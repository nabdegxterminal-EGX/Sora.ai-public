package dev.soraai.sora

import android.app.Application
import androidx.appcompat.app.AppCompatDelegate
import androidx.core.os.LocaleListCompat

/**
 * Applies the saved appearance and language before the first activity is created.
 *
 * Both used to live only inside AppCompatDelegate, which holds them in memory for the life of the
 * process. That made every choice look saved and then disappear on the next cold start.
 */
class SoraApp : Application() {

    override fun onCreate() {
        super.onCreate()
        val prefs = Prefs(this)

        AppCompatDelegate.setDefaultNightMode(
            when (prefs.themeMode) {
                "light" -> AppCompatDelegate.MODE_NIGHT_NO
                "dark" -> AppCompatDelegate.MODE_NIGHT_YES
                else -> AppCompatDelegate.MODE_NIGHT_FOLLOW_SYSTEM
            }
        )

        // Arabic is the app's own language until a choice is saved in Settings. Without a default the
        // screens fall back to the phone's locale, which is how a half-Arabic, half-English drawer happened.
        val lang = prefs.appLanguage.ifEmpty { "ar" }
        AppCompatDelegate.setApplicationLocales(LocaleListCompat.forLanguageTags(lang))
    }
}
