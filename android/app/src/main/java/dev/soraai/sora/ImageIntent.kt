package dev.soraai.sora

/**
 * Decides whether a chat message is asking for a picture, so the user never has to switch a mode on
 * first. Deliberately narrow: an asking verb plus an image noun, in Arabic or English, so a question
 * that merely mentions an image still goes to the chat model.
 */
object ImageIntent {

    private val arabicVerbs = listOf(
        "اعمل", "إعمل", "اعملي", "ارسم", "إرسم", "ارسملي", "صمم", "صممي", "انشئ", "أنشئ",
        "هات", "هاتلي", "عايز", "عاوز", "محتاج", "ولد"
    )
    private val arabicNouns = listOf(
        "صورة", "صوره", "لوجو", "لوغو", "شعار", "بوستر", "رسمة", "رسمه", "ايقونة", "أيقونة",
        "مونوجرام", "هوية", "علامة", "فيكتور", "براند"
    )
    private val english = Regex(
        "\\b(generate|create|make|draw|render|design)\\b[^.]{0,60}\\b(image|picture|logo|poster|illustration|drawing|icon|monogram|wordmark|emblem|badge|brandmark|favicon|brand|crest|seal|mark)\\b",
        RegexOption.IGNORE_CASE
    )
    private val englishOf = Regex("\\b(image|picture|logo|poster|illustration) of\\b", RegexOption.IGNORE_CASE)

    // An art verb on its own is a request too ("draw a red fox in the snow"), the same rule the
    // server's shared classifier uses. Code questions still go to chat.
    private val artLead = Regex("^(?:please\\s+)?(draw|paint|sketch|imagine)\\b", RegexOption.IGNORE_CASE)
    private val arabicArtLead = Regex("^(?:لو سمحت\\s+)?(ارسم|ارسملي|ارسم لى|ارسم لي|إرسم|صورلي|سوي)\\s")
    private val code = Regex(
        "\\b(function|class|python|javascript|typescript|sql|react|api|bug|error|stack ?trace|code|regex|html|css)\\b",
        RegexOption.IGNORE_CASE
    )

    // A bare "make it" only means something when the turn before it was a picture prompt. On its own
    // the server classifier calls it chat, which is how a prompt card ended in a text refusal.
    private val makeIt = Regex(
        "^(?:(?:ye(?:a|s|ah)|yep|ok(?:ay)?|sure|alright|fine|please)[,\\s]+)?(?:make(?:\\s+it)?|generate(?:\\s+it)?|do it|go|run it|render(?:\\s+it)?|try it|go ahead)\\s*[.!]?$",
        RegexOption.IGNORE_CASE
    )
    private val makeItArabic = Regex(
        "^(?:اعملها|اعمله|اعمل|نفذها|نفذ|هاتها|طلعها|يلا|يلّا|جربها|وريني|تمام|ماشي|طيب|ايوه|أيوة|ايوة|اوك|أوك)\\s*[.!]?$"
    )

    // A correction of the last answer ("make it image not code", "صورة مش كود") is a picture request
    // whose subject sits in the turn before it, so its own words say nothing about the picture.
    private val metaImage = Regex(
        "\\b(?:image|picture|photo)\\s+not\\s+(?:code|text|script)\\b|\\bas\\s+an?\\s+(?:image|picture)\\b|\\bturn\\s+(?:it|that|this)\\s+into\\s+an?\\s+(?:image|picture)\\b|\\bmake\\s+(?:it|that|this)\\s+an?\\s+(?:image|picture|logo)\\b",
        RegexOption.IGNORE_CASE
    )
    private val metaImageArabic = Regex("(?:صورة|صوره)\\s+مش\\s+(?:كود|نص)|(?:حولها|حوّلها|خليها|اعملها)\\s+(?:صورة|صوره)")

    /**
     * The picture description inside a reply: the prompt card when there is one, otherwise the reply's
     * own words. This is what "it" points at when the user says "make it an image" or "yea make it".
     */
    fun designFrom(reply: String): String? {
        val card = Regex("(?s)```(?:prompt)?\\s*(.*?)```").find(reply)?.groupValues?.get(1)?.trim()
        val body = (card ?: reply).replace(Regex("(?s)```.*?```"), " ")
        val plain = body
            .replace("**", "")
            .replace(Regex("(?m)^\\s*[#*>\\-]+\\s*"), " ")
            .replace(Regex("\\s+"), " ")
            .trim()
        if (plain.length < 40) return null
        return plain.take(700)
    }

    /** The user's message with the instruction part taken out: only what describes the picture survives. */
    fun visualPart(text: String): String = text
        .replace(Regex("(?i)\\b(?:make|turn|change|convert)\\s+(?:it|that|this)\\s+(?:into\\s+)?(?:an?\\s+)?(?:image|picture|photo|logo)\\b"), " ")
        .replace(Regex("(?i)\\b(?:image|picture|photo)\\s+not\\s+(?:code|text|script)\\b"), " ")
        .replace(Regex("(?i)\\b(?:not|مش)\\s+(?:code|a\\s+script|python|كود)\\b"), " ")
        .replace(Regex("(?:صورة|صوره)\\s+مش\\s+(?:كود|نص)"), " ")
        .replace(Regex("\\s+"), " ")
        .trim()
        .trim(',', '.', ' ', '،')

    /** A follow-up whose subject lives in the previous turn rather than in its own words. */
    fun needsReferent(text: String): Boolean {
        val t = text.trim()
        return metaImage.containsMatchIn(t) || metaImageArabic.containsMatchIn(t) || isMakeIt(t)
    }
    private val promptSignals = Regex(
        "\\b(lens|f/\\d(?:\\.\\d+)?|depth of field|bokeh|lighting|35mm|50mm|85mm|cinematic|photograph|portrait|aspect ratio|resolution|colou?r grading|prompt)\\b",
        RegexOption.IGNORE_CASE
    )
    private val promptSignalsArabic = listOf("برومبت", "عدسة", "إضاءة", "اضاءة", "دقة عالية", "خلفية ضبابية")

    /** A short "make it" reply, which only becomes an image request because of the turn before it. */
    fun isMakeIt(text: String): Boolean {
        val t = text.trim()
        return makeIt.matches(t) || makeItArabic.matches(t)
    }

    /** Whether a reply reads like a picture prompt (or the app's own prompt card) rather than an answer. */
    fun looksLikePrompt(text: String): Boolean {
        if (text.contains("```prompt")) return true
        val t = text.trim()
        if (t.length < 40) return false
        return promptSignals.containsMatchIn(t) || promptSignalsArabic.any { t.contains(it) }
    }

    /** The prompt inside a prompt card, without the fence or the markdown decoration. */
    fun promptFromCard(text: String): String {
        val fenced = Regex("(?s)```(?:prompt)?\\s*(.*?)```").find(text)?.groupValues?.get(1)
        val body = fenced ?: text
        return body.replace("**", "").replace("> ", "").trim()
    }

    fun looksLike(text: String): Boolean {
        val t = text.trim()
        if (t.isEmpty()) return false
        if (english.containsMatchIn(t) || englishOf.containsMatchIn(t)) return true
        if ((artLead.containsMatchIn(t) || arabicArtLead.containsMatchIn(t)) && !code.containsMatchIn(t)) return true
        val hasNoun = arabicNouns.any { t.contains(it) }
        if (!hasNoun) return false
        return arabicVerbs.any { t.contains(it) }
    }
}
