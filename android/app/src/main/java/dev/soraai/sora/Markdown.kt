package dev.soraai.sora

import android.graphics.Typeface
import android.text.Spannable
import android.text.SpannableStringBuilder
import android.text.style.BackgroundColorSpan
import android.text.style.ForegroundColorSpan
import android.text.style.RelativeSizeSpan
import android.text.style.StyleSpan
import android.text.style.TypefaceSpan

/**
 * Turns a reply into styled text: fenced blocks become monospace blocks with the
 * fences stripped, inline `code` becomes monospace, and the rest stays prose.
 */
object Markdown {

    private const val CODE_BG = 0xFF101010.toInt()
    private const val CODE_FG = 0xFFF2F2F2.toInt()

    private data class Segment(val code: Boolean, val text: String)

    /** What a fenced block is, which decides both its label and how its body is laid out. */
    enum class Kind { PROSE, CODE, PROMPT, WRITING }

    data class Block(val kind: Kind, val text: String)

    /**
     * Splits a reply into the pieces the chat draws separately: prose runs, and fenced blocks
     * tagged as code, prompt or plain writing. A fence keeps every line between its markers.
     */
    fun blocks(source: String): List<Block> {
        val out = ArrayList<Block>()
        val prose = StringBuilder()
        val body = StringBuilder()
        var tag = ""
        var inFence = false

        fun flushProse() {
            val text = prose.toString().trim('\n')
            if (text.isNotEmpty()) out.add(Block(Kind.PROSE, text))
            prose.setLength(0)
        }

        fun flushFence() {
            val text = body.toString().trimEnd('\n')
            if (text.isNotEmpty()) out.add(Block(classify(tag, text), text))
            body.setLength(0)
            tag = ""
        }

        source.replace("\r\n", "\n").split("\n").forEach { line ->
            val trimmed = line.trim()
            if (trimmed.startsWith("```")) {
                if (inFence) {
                    flushFence()
                    inFence = false
                } else {
                    flushProse()
                    tag = trimmed.removePrefix("```").trim()
                    inFence = true
                }
            } else if (inFence) {
                body.append(line).append("\n")
            } else {
                prose.append(line).append("\n")
            }
        }
        if (inFence) flushFence() else flushProse()
        return out
    }

    private fun classify(tag: String, text: String): Kind {
        val t = tag.lowercase()
        if (t.startsWith("prompt") || t == "برومبت") return Kind.PROMPT
        if (t == "text" || t == "txt" || t == "plain" || t == "note") return Kind.WRITING
        if (t.isNotEmpty() && t != "md" && t != "markdown") return Kind.CODE
        val codeish = text.count { it == '{' || it == '}' || it == ';' || it == '=' || it == '<' || it == '>' }
        val words = text.split(Regex("\\s+")).count { it.isNotEmpty() }
        return if (words > 12 && codeish.toFloat() / text.length.coerceAtLeast(1) < 0.02f) Kind.WRITING else Kind.CODE
    }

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

    /** One inline run: the text plus the spans it carries, so bold and italic can nest in one pass. */
    private class Run(val text: String, val bold: Boolean, val italic: Boolean, val code: Boolean)

    /**
     * Splits one line into runs for `code`, **bold** and *italic* / _italic_.
     * Every marker is consumed here, so a reply never shows its own asterisks.
     */
    private fun inlineRuns(line: String): List<Run> {
        val runs = ArrayList<Run>()
        var i = 0
        val plain = StringBuilder()
        fun flushPlain() {
            if (plain.isNotEmpty()) { runs.add(Run(plain.toString(), false, false, false)); plain.setLength(0) }
        }
        while (i < line.length) {
            val c = line[i]
            if (c == '`') {
                val close = line.indexOf('`', i + 1)
                if (close > i) {
                    flushPlain()
                    runs.add(Run(line.substring(i + 1, close), false, false, true))
                    i = close + 1
                    continue
                }
            }
            if (c == '*' && i + 1 < line.length && line[i + 1] == '*') {
                val close = line.indexOf("**", i + 2)
                if (close > i + 1) {
                    flushPlain()
                    // Bold can hold italics and code, so the inside is parsed again.
                    runs.addAll(inlineRuns(line.substring(i + 2, close)).map { Run(it.text, true, it.italic, it.code) })
                    i = close + 2
                    continue
                }
            }
            if (c == '*' || c == '_') {
                val close = line.indexOf(c, i + 1)
                // A lone marker (a stray star, a snake_case word) stays a character, not a style.
                if (close > i + 1 && line[i + 1] != ' ' && line[close - 1] != ' ') {
                    flushPlain()
                    runs.addAll(inlineRuns(line.substring(i + 1, close)).map { Run(it.text, it.bold, true, it.code) })
                    i = close + 1
                    continue
                }
            }
            plain.append(c)
            i++
        }
        flushPlain()
        return runs
    }

    private fun appendRuns(out: SpannableStringBuilder, runs: List<Run>, scale: Float) {
        runs.forEach { run ->
            val start = out.length
            out.append(if (run.code) run.text.replace(' ', '\u00A0') else run.text)
            val end = out.length
            if (end <= start) return@forEach
            if (run.bold) out.setSpan(StyleSpan(Typeface.BOLD), start, end, Spannable.SPAN_EXCLUSIVE_EXCLUSIVE)
            if (run.italic) out.setSpan(StyleSpan(Typeface.ITALIC), start, end, Spannable.SPAN_EXCLUSIVE_EXCLUSIVE)
            if (scale != 1f) out.setSpan(RelativeSizeSpan(scale), start, end, Spannable.SPAN_EXCLUSIVE_EXCLUSIVE)
            if (run.code) {
                out.setSpan(TypefaceSpan("monospace"), start, end, Spannable.SPAN_EXCLUSIVE_EXCLUSIVE)
                out.setSpan(BackgroundColorSpan(CODE_BG), start, end, Spannable.SPAN_EXCLUSIVE_EXCLUSIVE)
            }
        }
    }

    private val heading = Regex("^\\s*#{1,6}\\s+(.*)$")
    private val bullet = Regex("^(\\s*)[*\\-+]\\s+(.*)$")
    private val numbered = Regex("^(\\s*)(\\d{1,2})[.)]\\s+(.*)$")

    /**
     * Draws prose the way it was written: headings lose their hashes and get larger and bolder,
     * bullets become a real dot at the right indent, numbers stay as typed, and bold and italic
     * become styles instead of visible asterisks.
     */
    private fun appendProse(out: SpannableStringBuilder, text: String) {
        val lines = text.split("\n")
        lines.forEachIndexed { index, line ->
            if (index > 0) out.append("\n")
            val head = heading.find(line)
            if (head != null) {
                appendRuns(out, inlineRuns(head.groupValues[1]), 1.18f)
                // The heading's own weight, so a heading without ** still reads as one.
                val start = out.length - head.groupValues[1].length
                if (start >= 0 && out.length > start) {
                    out.setSpan(StyleSpan(Typeface.BOLD), start, out.length, Spannable.SPAN_EXCLUSIVE_EXCLUSIVE)
                }
                return@forEachIndexed
            }
            val dot = bullet.find(line)
            if (dot != null) {
                val indent = "    ".repeat(dot.groupValues[1].replace("\t", "    ").length / 4)
                out.append(indent).append("\u2022 ")
                appendRuns(out, inlineRuns(dot.groupValues[2]), 1f)
                return@forEachIndexed
            }
            val num = numbered.find(line)
            if (num != null) {
                val indent = "    ".repeat(num.groupValues[1].replace("\t", "    ").length / 4)
                out.append(indent).append(num.groupValues[2]).append(". ")
                appendRuns(out, inlineRuns(num.groupValues[3]), 1f)
                return@forEachIndexed
            }
            appendRuns(out, inlineRuns(line), 1f)
        }
    }
}
