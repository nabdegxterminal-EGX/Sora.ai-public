package dev.soraai.sora

import android.content.Context
import org.json.JSONObject

class Prefs(context: Context) {
    private companion object { const val PREFIX = "v1:" }

    private val prefs = context.applicationContext.getSharedPreferences("sora", Context.MODE_PRIVATE)

    /**
     * The long-lived credential. Stored encrypted with a Keystore-held key ("v1:" prefix).
     * An older plaintext value is encrypted in place on first read, so nobody is signed out.
     */
    var refreshToken: String
        get() {
            val stored = prefs.getString("refresh_token", "").orEmpty()
            if (stored.isEmpty()) return ""
            if (stored.startsWith(PREFIX)) {
                val plain = SecurePrefs.decrypt(stored.removePrefix(PREFIX))
                if (plain != null) return plain
                // The Keystore key is gone (for example after a restore on another device),
                // so this token can never be read again: drop it and sign in fresh.
                prefs.edit().remove("refresh_token").apply()
                return ""
            }
            refreshToken = stored
            return stored
        }
        set(value) {
            if (value.isEmpty()) {
                prefs.edit().remove("refresh_token").apply()
                return
            }
            val encrypted = SecurePrefs.encrypt(value)
            if (encrypted != null) {
                prefs.edit().putString("refresh_token", PREFIX + encrypted).apply()
            } else {
                // Keystore refused, which should not happen on API 24+. Keep the session working
                // rather than signing the user out, and leave a trace for the next audit.
                android.util.Log.w("SoraPrefs", "Keystore encryption unavailable; token stored unencrypted")
                prefs.edit().putString("refresh_token", value).apply()
            }
        }

    var email: String
        get() = prefs.getString("email", "").orEmpty()
        set(value) {
            prefs.edit().putString("email", value).apply()
        }

    /**
     * Appearance: "light", "dark" or "system". AppCompatDelegate keeps its default night mode in
     * memory only, so without this the choice was lost on every cold start.
     */
    var themeMode: String
        get() = prefs.getString("theme_mode", "system").orEmpty()
        set(value) {
            prefs.edit().putString("theme_mode", value).apply()
        }

    /** "ar", "en" or "" to follow the phone. Also in memory only inside AppCompat, so stored here. */
    var appLanguage: String
        get() = prefs.getString("app_language", "").orEmpty()
        set(value) {
            prefs.edit().putString("app_language", value).apply()
        }

    /** Web search toggle next to the composer pill: the server fetches real sources and cites them. */
    var webSearch: Boolean
        get() = prefs.getBoolean("web_search", false)
        set(value) {
            prefs.edit().putBoolean("web_search", value).apply()
        }

    /** Fast (Groq) or Deep (Gemini), the composer pill. */
    /** The composer's model mode: fast, expert, heavy, build or auto. */
    var modelMode: String
        get() = prefs.getString("model_mode", "fast") ?: "fast"
        set(value) {
            prefs.edit().putString("model_mode", value).apply()
        }

    var fastMode: Boolean
        get() = prefs.getBoolean("fast_mode", true)
        set(value) {
            prefs.edit().putBoolean("fast_mode", value).apply()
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

    /**
     * Stable folder name for everything this app keeps on the device for one account. Two accounts on
     * the same phone must never see each other's images, so nothing local is stored outside this key.
     */
    fun accountKey(): String {
        val seed = email.trim().lowercase()
        if (seed.isEmpty()) return "signed-out"
        return try {
            val digest = java.security.MessageDigest.getInstance("SHA-256")
            digest.digest(seed.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }.take(16)
        } catch (e: Exception) {
            Integer.toHexString(seed.hashCode())
        }
    }

    fun clear() {
        prefs.edit().clear().apply()
    }
}
