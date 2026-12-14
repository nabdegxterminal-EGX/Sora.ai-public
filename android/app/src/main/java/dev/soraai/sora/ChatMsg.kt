package dev.soraai.sora

data class ChatMsg(
    val role: String,
    val content: String,
    val pending: Boolean = false,
    val imageData: String = "",
    val imageMime: String = "",
    /** When this message happened, in milliseconds. 0 means "stamp it when it is added". */
    val createdAt: Long = 0L,
    /** Written with no connection: it is on the phone, waiting, and has not reached the server. */
    val queued: Boolean = false
)
