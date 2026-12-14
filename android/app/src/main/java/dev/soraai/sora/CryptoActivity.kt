package dev.soraai.sora

import android.os.Bundle
import android.util.Base64
import android.view.Gravity
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import java.security.MessageDigest
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/**
 * The website's crypto lab, natively: the same hashes, the same Base64 round trip and the same
 * HMAC, computed on the phone with the platform's own MessageDigest and Mac. Nothing leaves the
 * device, which is what the lab promises.
 */
class CryptoActivity : AppCompatActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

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
            text = getString(R.string.crypto_title)
            textSize = 17f
            setTextColor(getColor(R.color.fg))
        }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        root.addView(bar)

        val body = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(16, 8, 16, 32)
        }
        root.addView(ScrollView(this).apply { addView(body) })

        body.addView(section(getString(R.string.crypto_input)))
        val input = field(getString(R.string.crypto_input_hint), multiLine = true)
        body.addView(input)

        val out = TextView(this).apply {
            textSize = 13f
            setTextColor(getColor(R.color.fg))
            setTextIsSelectable(true)
            typeface = android.graphics.Typeface.MONOSPACE
            setPadding(dp(14), dp(12), dp(14), dp(12))
            background = androidx.appcompat.content.res.AppCompatResources.getDrawable(
                this@CryptoActivity, R.drawable.card_bg
            )
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        }

        body.addView(section(getString(R.string.crypto_hashes)))
        body.addView(buttonRow(listOf(
            "MD5" to { show(out, hash("MD5", input.text.toString())) },
            "SHA-1" to { show(out, hash("SHA-1", input.text.toString())) },
            "SHA-256" to { show(out, hash("SHA-256", input.text.toString())) },
            "SHA-512" to { show(out, hash("SHA-512", input.text.toString())) }
        )))

        body.addView(section(getString(R.string.crypto_base64)))
        body.addView(buttonRow(listOf(
            getString(R.string.crypto_encode) to {
                show(out, Base64.encodeToString(input.text.toString().toByteArray(), Base64.NO_WRAP))
            },
            getString(R.string.crypto_decode) to {
                show(out, try {
                    String(Base64.decode(input.text.toString().trim(), Base64.DEFAULT))
                } catch (e: Exception) {
                    getString(R.string.crypto_not_base64)
                })
            }
        )))

        body.addView(section(getString(R.string.crypto_hmac)))
        val key = field(getString(R.string.crypto_key_hint), multiLine = false)
        body.addView(key)
        body.addView(buttonRow(listOf(
            getString(R.string.crypto_sign) to { show(out, hmac(input.text.toString(), key.text.toString())) }
        )))

        body.addView(out)
        setContentView(root)
    }

    private fun show(out: TextView, text: String) {
        out.text = text
    }

    private fun hash(algorithm: String, text: String): String = try {
        val digest = MessageDigest.getInstance(algorithm)
        digest.digest(text.toByteArray()).joinToString("") { "%02x".format(it) }
    } catch (e: Exception) {
        e.message ?: getString(R.string.tools_failed)
    }

    private fun hmac(text: String, key: String): String = try {
        if (key.isEmpty()) {
            getString(R.string.crypto_key_needed)
        } else {
            val mac = Mac.getInstance("HmacSHA256")
            mac.init(SecretKeySpec(key.toByteArray(), "HmacSHA256"))
            mac.doFinal(text.toByteArray()).joinToString("") { "%02x".format(it) }
        }
    } catch (e: Exception) {
        e.message ?: getString(R.string.tools_failed)
    }

    private fun section(title: String): TextView = TextView(this).apply {
        text = title
        textSize = 12f
        setTextColor(getColor(R.color.muted))
        setPadding(8, 20, 8, 8)
    }

    private fun field(hint: String, multiLine: Boolean): EditText = EditText(this).apply {
        this.hint = hint
        textSize = 15f
        setSingleLine(!multiLine)
        if (multiLine) minLines = 3
        setTextColor(getColor(R.color.fg))
        setHintTextColor(getColor(R.color.muted))
        setPadding(dp(14), dp(12), dp(14), dp(12))
        background = androidx.appcompat.content.res.AppCompatResources.getDrawable(
            this@CryptoActivity, R.drawable.card_bg
        )
        layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
            bottomMargin = dp(8)
        }
    }

    private fun buttonRow(buttons: List<Pair<String, () -> Unit>>): LinearLayout {
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = dp(6)
            }
        }
        buttons.forEach { (label, action) ->
            row.addView(Button(this).apply {
                text = label
                textSize = 12f
                setOnClickListener { action() }
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                    marginEnd = dp(4)
                }
            })
        }
        return row
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()
}
