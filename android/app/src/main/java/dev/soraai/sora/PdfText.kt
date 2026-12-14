package dev.soraai.sora

import android.content.Context
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.text.PDFTextStripper
import org.json.JSONArray
import org.json.JSONObject
import java.io.InputStream
import java.text.Normalizer

/**
 * Reading a PDF on the phone. The file is opened here and its text is pulled out here; only that
 * text ever goes to the server. Every page keeps its number so an answer can say which page it
 * came from.
 *
 * A scan has no text to pull out. Rather than pretend, [looksScanned] says so and the screen tells
 * him plainly that scanned PDFs are not read on the phone yet.
 */
object PdfText {
    /** The same ceiling the site states before a file is picked. */
    const val MAX_BYTES = 10 * 1024 * 1024

    /** The same page cap the server applies. */
    const val MAX_PAGES = 400

    private const val SCANNED_CHARS_PER_PAGE = 40

    private var prepared = false

    fun prepare(context: Context) {
        if (prepared) return
        PDFBoxResourceLoader.init(context.applicationContext)
        prepared = true
    }

    data class Read(val pages: JSONArray, val pageCount: Int, val chars: Int, val scanned: Boolean)

    /**
     * Text of every page, in order, with the page number on each. Presentation-form Arabic is put
     * back into ordinary letters, the same as the site does, so a word he types finds its page.
     */
    fun read(context: Context, input: InputStream): Read {
        prepare(context)
        PDDocument.load(input).use { doc ->
            val total = minOf(doc.numberOfPages, MAX_PAGES)
            val pages = JSONArray()
            var chars = 0
            val stripper = PDFTextStripper()
            for (page in 1..total) {
                stripper.startPage = page
                stripper.endPage = page
                val raw = stripper.getText(doc)
                val text = Normalizer.normalize(raw, Normalizer.Form.NFKC)
                    .replace(Regex("\\s+"), " ")
                    .trim()
                chars += text.replace(" ", "").length
                pages.put(JSONObject().put("page", page).put("text", text))
            }
            val scanned = total == 0 || chars / total < SCANNED_CHARS_PER_PAGE
            return Read(pages, total, chars, scanned)
        }
    }
}
