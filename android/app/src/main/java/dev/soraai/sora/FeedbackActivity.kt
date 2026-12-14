package dev.soraai.sora

import android.os.Bundle
import android.text.InputType
import android.view.Gravity
import android.view.ViewGroup
import android.widget.EditText
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import java.util.concurrent.Executors

/**
 * Feedback: what the person thinks of Sora and what should change.
 * Sent to the same endpoint the site uses, so it lands in the account the owner reads at /feedback.
 */
class FeedbackActivity : AppCompatActivity() {

    private lateinit var prefs: Prefs
    private val io = Executors.newSingleThreadExecutor()
    private val stars = ArrayList<ImageView>()
    private var rating = 0
    private lateinit var opinionField: EditText
    private lateinit var improveField: EditText
    private lateinit var nameField: EditText
    private lateinit var status: TextView
    private lateinit var send: TextView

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
        bar.addView(TextView(this).apply {
            text = "\u2190"
            textSize = 22f
            setTextColor(getColor(R.color.fg))
            setPadding(16, 8, 16, 8)
            setOnClickListener { finish() }
        })
        bar.addView(TextView(this).apply {
            text = getString(R.string.feedback_title)
            textSize = 17f
            setTextColor(getColor(R.color.fg))
        }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        root.addView(bar)

        val body = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(16, 8, 16, 24)
        }
        root.addView(ScrollView(this).apply { addView(body) })

        body.addView(section(getString(R.string.feedback_rating)))
        val starRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(4, 0, 4, 4)
        }
        for (i in 1..5) {
            val star = ImageView(this).apply {
                setImageResource(R.drawable.ic_star)
                setPadding(dp(8), dp(4), dp(8), dp(4))
                contentDescription = i.toString()
                setOnClickListener {
                    rating = if (rating == i) 0 else i
                    paintStars()
                }
            }
            stars.add(star)
            starRow.addView(star, LinearLayout.LayoutParams(dp(44), dp(44)))
        }
        body.addView(starRow)
        paintStars()

        body.addView(section(getString(R.string.feedback_opinion)))
        opinionField = field(getString(R.string.feedback_opinion_hint), 4)
        body.addView(opinionField)

        body.addView(section(getString(R.string.feedback_improve)))
        improveField = field(getString(R.string.feedback_improve_hint), 3)
        body.addView(improveField)

        body.addView(section(getString(R.string.feedback_name)))
        nameField = field("", 1).apply { inputType = InputType.TYPE_CLASS_TEXT }
        body.addView(nameField)

        send = TextView(this).apply {
            text = getString(R.string.feedback_send)
            textSize = 15f
            gravity = Gravity.CENTER
            setTextColor(0xFF000000.toInt())
            setBackgroundColor(0xFFFFFFFF.toInt())
            setPadding(16, dp(14), 16, dp(14))
            setOnClickListener { submit() }
        }
        body.addView(send, LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT,
        ).apply { topMargin = dp(20) })

        status = TextView(this).apply {
            textSize = 12f
            setTextColor(getColor(R.color.muted))
            setPadding(dp(8), dp(12), dp(8), 0)
        }
        body.addView(status)

        body.addView(TextView(this).apply {
            text = getString(R.string.feedback_note)
            textSize = 11f
            setTextColor(getColor(R.color.muted))
            setPadding(dp(8), dp(8), dp(8), 0)
        })

        setContentView(root)
    }

    private fun submit() {
        val opinion = opinionField.text.toString().trim()
        val improve = improveField.text.toString().trim()
        if (opinion.length < 2 && improve.length < 2) {
            status.text = getString(R.string.feedback_need_text)
            return
        }
        send.isEnabled = false
        send.alpha = 0.5f
        status.text = ""
        val name = nameField.text.toString().trim()
        io.execute {
            val result = runCatching {
                Api.withSession(prefs) { Api.submitFeedback(rating, opinion, improve, name) }
            }
            runOnUiThread {
                if (isFinishing) return@runOnUiThread
                send.isEnabled = true
                send.alpha = 1f
                result.onSuccess {
                    status.text = getString(R.string.feedback_sent)
                    opinionField.setText("")
                    improveField.setText("")
                    nameField.setText("")
                    rating = 0
                    paintStars()
                }.onFailure { e ->
                    status.text = e.message?.takeIf { it.isNotBlank() } ?: getString(R.string.feedback_failed)
                }
            }
        }
    }

    private fun paintStars() {
        val on = 0xFFFACC15.toInt()
        val off = ContextCompat.getColor(this, R.color.muted)
        stars.forEachIndexed { index, view -> view.setColorFilter(if (index < rating) on else off) }
    }

    private fun field(hintText: String, lines: Int): EditText = EditText(this).apply {
        hint = hintText
        setHintTextColor(getColor(R.color.muted))
        setTextColor(getColor(R.color.fg))
        textSize = 14f
        minLines = lines
        inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE
        setBackgroundColor(getColor(R.color.bubble_ai))
        setPadding(dp(14), dp(12), dp(14), dp(12))
    }

    private fun section(title: String): TextView = TextView(this).apply {
        text = title
        textSize = 12f
        setTextColor(getColor(R.color.muted))
        setPadding(dp(8), dp(20), dp(8), dp(8))
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    override fun onDestroy() {
        io.shutdown()
        super.onDestroy()
    }
}
