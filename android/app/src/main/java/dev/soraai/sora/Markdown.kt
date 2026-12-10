package dev.soraai.sora

import android.text.Spannable
import android.text.SpannableStringBuilder
import android.text.style.BackgroundColorSpan
import android.text.style.ForegroundColorSpan
import android.text.style.TypefaceSpan

/**
 * Turns a reply into styled text: fenced blocks become monospace blocks with the
 * fences stripped, inline `code` becomes monospace, and the rest stays prose.
 */
object Markdown {

    private const val CODE_BG = 0xFF101010.toInt()
    private const val CODE_FG = 0xFFF2F2F2.toInt()

    private data class Segment(val code: Boolean, val text: String)

    fun render(source: String): CharSequence {
        val segments = parse(source.replace("\r\n", "\n"))
        val out = SpannableStringBuilder()
        segments.forEachIndexed { index, segment ->
            if (index > 0) out.append("\n")
            if (segment.code) {
                appendCode(out, segment.text)
            } else {
                appendProse(out, segment.text)
            }
        }
        return out
    }

    private fun parse(source: String): List<Segment> {
        val segments = ArrayList<Segment>()
        val prose = StringBuilder()
        val code = StringBuilder()
        var inCode = false

        fun flushProse() {
            val text = prose.toString().trim('\n')
            if (text.isNotEmpty()) segments.add(Segment(false, text))
            prose.setLength(0)
        }

        fun flushCode() {
            val text = code.toString().trim('\n')
            if (text.isNotEmpty()) segments.add(Segment(true, text))
            code.setLength(0)
        }

        source.split("\n").forEach { line ->
            if (line.trim().startsWith("```")) {
                if (inCode) {
                    flushCode()
                    inCode = false
                } else {
                    flushProse()
                    inCode = true
                }
            } else if (inCode) {
                code.append(line).append("\n")
            } else {
                prose.append(line).append("\n")
            }
        }
        if (inCode) flushCode() else flushProse()
        return segments
    }

    private fun appendCode(out: SpannableStringBuilder, text: String) {
        val start = out.length
        out.append(text)
        val end = out.length
        if (end <= start) return
        out.setSpan(TypefaceSpan("monospace"), start, end, Spannable.SPAN_EXCLUSIVE_EXCLUSIVE)
        out.setSpan(BackgroundColorSpan(CODE_BG), start, end, Spannable.SPAN_EXCLUSIVE_EXCLUSIVE)
        out.setSpan(ForegroundColorSpan(CODE_FG), start, end, Spannable.SPAN_EXCLUSIVE_EXCLUSIVE)
    }

    private fun appendProse(out: SpannableStringBuilder, text: String) {
        var index = 0
        while (index < text.length) {
            val open = text.indexOf('`', index)
            if (open < 0) {
                out.append(text.substring(index))
                return
            }
            val close = text.indexOf('`', open + 1)
            if (close < 0) {
                out.append(text.substring(index))
                return
            }
            out.append(text.substring(index, open))
            val start = out.length
            out.append(text.substring(open + 1, close).replace(' ', '\u00A0'))
            val end = out.length
            if (end > start) {
                out.setSpan(TypefaceSpan("monospace"), start, end, Spannable.SPAN_EXCLUSIVE_EXCLUSIVE)
                out.setSpan(BackgroundColorSpan(CODE_BG), start, end, Spannable.SPAN_EXCLUSIVE_EXCLUSIVE)
            }
            index = close + 1
        }
    }
}
