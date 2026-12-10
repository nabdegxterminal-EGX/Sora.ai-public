package dev.soraai.sora

/**
 * A chat title should name the conversation, not repeat the opening word.
 * "hi" is a greeting, not a subject: when the first message is only a greeting
 * (or too short to name anything), the title comes from Sora's first reply.
 * Mirrors makeChatTitle() in the website so a chat reads the same in both apps.
 */
object Titles {

    private val GREETING = Regex(
        "^(hi+|hey+|hello+|yo|sup|hiya|salam|salaam|سلام|أهلا|اهلا|مرحبا|صباح الخير|مساء الخير|" +
            "good (morning|evening|afternoon)|test(ing)?( 1)?|ok|okay|thanks|thank you)[\\s!.?؟،,]*$",
        RegexOption.IGNORE_CASE
    )

    private val CODE_FENCE = Regex("```[\\s\\S]*?```")
    private val MARKUP = Regex("[*_`#>|]")
    private val SPACES = Regex("\\s+")
    private val SENTENCE_END = Regex("(?<=[.!?؟])\\s")

    fun make(firstUser: String, firstReply: String? = null): String {
        val user = clean(firstUser)
        val reply = clean(firstReply.orEmpty())
        val userIsSubject = user.length >= 12 && !GREETING.matches(user)
        val source = if (userIsSubject) user else if (reply.isNotEmpty()) reply else user
        if (source.isEmpty()) return "New chat"
        val sentences = source.split(SENTENCE_END)
        // Skip a throwaway opener like "Sure!" or "Of course!" when a longer sentence follows.
        val sentence = sentences.firstOrNull { it.trim().length >= 20 }
            ?: sentences.firstOrNull().orEmpty().ifEmpty { source }
        var title = ""
        for (word in sentence.split(" ")) {
            if ((title + " " + word).trim().length > 48) break
            title = (title + " " + word).trim()
        }
        if (title.isEmpty()) title = sentence.take(48).trim()
        return title.ifEmpty { "New chat" }
    }

    private fun clean(value: String): String =
        value.replace(CODE_FENCE, " ")
            .replace(MARKUP, "")
            .replace(SPACES, " ")
            .trim()
}
