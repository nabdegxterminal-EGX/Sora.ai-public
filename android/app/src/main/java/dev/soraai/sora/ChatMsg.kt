package dev.soraai.sora

data class ChatMsg(val role: String, val content: String, val pending: Boolean = false)
