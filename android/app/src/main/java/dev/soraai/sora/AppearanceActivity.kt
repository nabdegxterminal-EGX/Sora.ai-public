package dev.soraai.sora

import android.os.Bundle
import android.view.Gravity
import android.view.ViewGroup
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.app.AppCompatDelegate

/** Appearance: the theme as three square cards, the same shape as the reference screen. */
class AppearanceActivity : AppCompatActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(getColor(R.color.bg))
            setPadding(16, 8, 16, 16)
        }

        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, 8, 0, 8)
        }
        bar.addView(ImageView(this).apply {
            setImageResource(R.drawable.ic_arrow_back)
            setColorFilter(getColor(R.color.fg))
            setPadding(16, 12, 16, 12)
            contentDescription = getString(R.string.settings_close)
            setOnClickListener { finish() }
        }, LinearLayout.LayoutParams(dp(48), dp(48)))
        bar.addView(TextView(this).apply {
            text = getString(R.string.settings_appearance)
            textSize = 17f
            setTextColor(getColor(R.color.fg))
        }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        root.addView(bar)

        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        val mode = currentMode()
        listOf(
            Triple(R.string.appearance_light, AppCompatDelegate.MODE_NIGHT_NO, mode == AppCompatDelegate.MODE_NIGHT_NO),
            Triple(R.string.appearance_dark, AppCompatDelegate.MODE_NIGHT_YES, mode == AppCompatDelegate.MODE_NIGHT_YES),
            Triple(R.string.appearance_system, AppCompatDelegate.MODE_NIGHT_FOLLOW_SYSTEM, mode == AppCompatDelegate.MODE_NIGHT_FOLLOW_SYSTEM)
        ).forEach { (label, nightMode, active) ->
            val card = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.CENTER
                setPadding(0, dp(24), 0, dp(24))
                setBackgroundColor(if (active) getColor(R.color.fg) else getColor(R.color.surface_raised))
                setOnClickListener {
                    val key = when (nightMode) {
                        AppCompatDelegate.MODE_NIGHT_NO -> "light"
                        AppCompatDelegate.MODE_NIGHT_YES -> "dark"
                        else -> "system"
                    }
                    Prefs(this@AppearanceActivity).themeMode = key
                    AppCompatDelegate.setDefaultNightMode(nightMode)
                    recreate()
                }
            }
            card.addView(TextView(this).apply {
                text = getString(label)
                textSize = 13f
                gravity = Gravity.CENTER
                setTextColor(if (active) getColor(R.color.bg) else getColor(R.color.fg))
            })
            row.addView(card, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                marginEnd = dp(10)
            })
        }
        root.addView(row)

        setContentView(root)
    }

    private fun currentMode(): Int {
        val stored = AppCompatDelegate.getDefaultNightMode()
        return if (stored == AppCompatDelegate.MODE_NIGHT_UNSPECIFIED) AppCompatDelegate.MODE_NIGHT_FOLLOW_SYSTEM else stored
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()
}
