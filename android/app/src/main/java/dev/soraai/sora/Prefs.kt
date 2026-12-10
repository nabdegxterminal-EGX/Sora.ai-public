package dev.soraai.sora

import android.content.Context
import org.json.JSONObject

class Prefs(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences("sora", Context.MODE_PRIVATE)

    var refreshToken: String
        get() = prefs.getString("refresh_token", "").orEmpty()
        set(value) {
            prefs.edit().putString("refresh_token", value).apply()
        }

    var email: String
        get() = prefs.getString("email", "").orEmpty()
        set(value) {
            prefs.edit().putString("email", value).apply()
        }

    /** Chats the user pinned in the drawer. Stored on this device only. */
    var pinnedChats: Set<String>
        get() = prefs.getStringSet("pinned_chats", emptySet())?.toSet() ?: emptySet()
        set(value) {
            prefs.edit().putStringSet("pinned_chats", value).apply()
        }

    fun isPinned(chatId: String): Boolean = pinnedChats.contains(chatId)

    /** Returns true when the chat is pinned after the toggle. */
    fun togglePinned(chatId: String): Boolean {
        val next = pinnedChats.toMutableSet()
        val nowPinned = if (next.contains(chatId)) {
            next.remove(chatId)
            false
        } else {
            next.add(chatId)
            true
        }
        pinnedChats = next
        return nowPinned
    }

    /**
     * First part of every chat opened on this device, so the drawer's search box
     * can match what was said inside a chat without asking the server for all of them.
     */
    fun rememberSnippet(chatId: String, text: String) {
        if (chatId.isEmpty() || text.isBlank()) return
        val map = try {
            JSONObject(prefs.getString("chat_snippets", "{}") ?: "{}")
        } catch (e: Exception) {
            JSONObject()
        }
        map.put(chatId, text.take(4000))
        prefs.edit().putString("chat_snippets", map.toString()).apply()
    }

    fun snippetFor(chatId: String): String {
        val map = try {
            JSONObject(prefs.getString("chat_snippets", "{}") ?: "{}")
        } catch (e: Exception) {
            JSONObject()
        }
        return map.optString(chatId, "")
    }

    fun forgetChat(chatId: String) {
        val map = try {
            JSONObject(prefs.getString("chat_snippets", "{}") ?: "{}")
        } catch (e: Exception) {
            JSONObject()
        }
        map.remove(chatId)
        prefs.edit().putString("chat_snippets", map.toString()).apply()
        if (pinnedChats.contains(chatId)) {
            pinnedChats = pinnedChats - chatId
        }
    }

    fun clear() {
        prefs.edit().clear().apply()
    }
}
