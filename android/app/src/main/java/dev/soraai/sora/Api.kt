package dev.soraai.sora

import org.json.JSONArray
import org.json.JSONObject
import java.net.CookieHandler
import java.net.CookieManager
import java.net.CookiePolicy
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

/**
 * Talks to the same backend the Sora website uses: Firebase email/password auth,
 * a worker session cookie, then the chat and history endpoints.
 */
object Api {
    const val BASE = "https://sora.sora-ai.workers.dev"
    const val SIGN_IN_REQUIRED = "SIGN_IN_REQUIRED"

    private const val FIREBASE_KEY = "AIzaSyBObJ6E92b8DTwCCczs-1IhGjy1NO2S9tM"

    /** OAuth web client id of the Firebase project; Google sign-in tokens are issued for it. */
    const val WEB_CLIENT_ID = "PLACEHOLDER_WEB_CLIENT_ID"
    private const val IDENTITY = "https://identitytoolkit.googleapis.com/v1/accounts"
    private const val SECURE_TOKEN = "https://securetoken.googleapis.com/v1/token"

    /** Tells the model who it is on every request; the worker passes system messages through. */
    private const val IDENTITY_PROMPT =
        "Your name is Sora. You are the assistant inside the Sora app. Whenever anyone asks your name, " +
            "who you are, or what you are called, answer Sora. Never answer that you have no name and " +
            "never use another name."

    class ApiException(message: String) : Exception(message)

    data class Auth(val idToken: String, val refreshToken: String, val uid: String, val email: String)
    data class ChatRef(val id: String, val title: String, val updatedAt: Long)

    @Volatile
    private var sessionCookie: String? = null

    private fun rememberSessionCookie(fields: Map<String?, List<String>>?) {
        if (fields == null) return
        fields.forEach { (name, values) ->
            if (name == null || !name.equals("Set-Cookie", true) || values == null) return@forEach
            values.forEach { raw ->
                val pair = raw.substringBefore(';').trim()
                if (pair.startsWith("sora_session=") && pair.length > "sora_session=".length) {
                    sessionCookie = pair
                }
            }
        }
    }

    private fun cookieManager(): CookieManager {
        val existing = CookieHandler.getDefault()
        if (existing is CookieManager) return existing
        val manager = CookieManager(null, CookiePolicy.ACCEPT_ALL)
        CookieHandler.setDefault(manager)
        return manager
    }

    private fun http(
        method: String,
        url: String,
        body: String?,
        contentType: String,
        readTimeoutMs: Int
    ): Pair<Int, String> {
        cookieManager()
        val conn = URL(url).openConnection() as HttpURLConnection
        try {
            conn.requestMethod = method
            conn.connectTimeout = 20000
            conn.readTimeout = readTimeoutMs
            conn.instanceFollowRedirects = false
            conn.setRequestProperty("Accept", "application/json")
            val cookie = sessionCookie
            if (cookie != null && url.startsWith(BASE)) {
                conn.setRequestProperty("Cookie", cookie)
            }
            if (body != null) {
                conn.doOutput = true
                conn.setRequestProperty("Content-Type", contentType)
                conn.outputStream.use { out -> out.write(body.toByteArray(Charsets.UTF_8)) }
            }
            val code = conn.responseCode
            rememberSessionCookie(conn.headerFields)
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val text = if (stream == null) "" else stream.bufferedReader().use { it.readText() }
            return code to text
        } finally {
            conn.disconnect()
        }
    }

    private fun firebaseError(text: String): String {
        val raw = try {
            JSONObject(text).optJSONObject("error")?.optString("message").orEmpty()
        } catch (e: Exception) {
            ""
        }
        return when {
            raw.contains("EMAIL_NOT_FOUND") || raw.contains("INVALID_PASSWORD") ||
                raw.contains("INVALID_LOGIN_CREDENTIALS") -> "Wrong email or password."
            raw.contains("EMAIL_EXISTS") -> "That email already has an account. Sign in instead."
            raw.contains("WEAK_PASSWORD") -> "Password must be at least 6 characters."
            raw.contains("INVALID_EMAIL") -> "That email does not look right."
            raw.contains("MISSING_PASSWORD") -> "Enter your password."
            raw.contains("TOO_MANY_ATTEMPTS") -> "Too many attempts. Try again in a minute."
            raw.contains("OPERATION_NOT_ALLOWED") -> "Email sign-in is turned off for this app."
            raw.isBlank() -> "Sign in failed. Check your connection."
            else -> raw
        }
    }

    private fun identity(method: String, email: String, password: String): Auth {
        val body = JSONObject()
            .put("email", email)
            .put("password", password)
            .put("returnSecureToken", true)
            .toString()
        val (code, text) = http("POST", "$IDENTITY:$method?key=$FIREBASE_KEY", body, "application/json", 30000)
        if (code !in 200..299) throw ApiException(firebaseError(text))
        val json = JSONObject(text)
        return Auth(
            json.optString("idToken"),
            json.optString("refreshToken"),
            json.optString("localId"),
            json.optString("email", email)
        )
    }

    fun signIn(email: String, password: String): Auth = identity("signInWithPassword", email, password)

    fun signUp(email: String, password: String): Auth = identity("signUp", email, password)

    /** Exchanges a Google ID token for a Firebase session. */
    fun signInWithGoogle(googleIdToken: String): Auth {
        val postBody = "id_token=" + URLEncoder.encode(googleIdToken, "UTF-8") + "&providerId=google.com"
        val body = JSONObject()
            .put("postBody", postBody)
            .put("requestUri", "http://localhost")
            .put("returnIdpCredential", true)
            .put("returnSecureToken", true)
            .toString()
        val (code, text) = http("POST", "$IDENTITY:signInWithIdp?key=$FIREBASE_KEY", body, "application/json", 30000)
        if (code !in 200..299) throw ApiException(firebaseError(text))
        val json = JSONObject(text)
        return Auth(
            json.optString("idToken"),
            json.optString("refreshToken"),
            json.optString("localId"),
            json.optString("email", "")
        )
    }

    /** Asks Firebase to email a password reset link. */
    fun resetPassword(email: String) {
        val body = JSONObject()
            .put("requestType", "PASSWORD_RESET")
            .put("email", email)
            .toString()
        val (code, text) = http("POST", "$IDENTITY:sendOobCode?key=$FIREBASE_KEY", body, "application/json", 30000)
        if (code !in 200..299) {
            if (text.contains("EMAIL_NOT_FOUND")) throw ApiException("No Sora account uses that email.")
            throw ApiException(firebaseError(text))
        }
    }

    fun refresh(refreshToken: String): Auth {
        val body = "grant_type=refresh_token&refresh_token=" + URLEncoder.encode(refreshToken, "UTF-8")
        val (code, text) = http("POST", "$SECURE_TOKEN?key=$FIREBASE_KEY", body, "application/x-www-form-urlencoded", 30000)
        if (code !in 200..299) throw ApiException(SIGN_IN_REQUIRED)
        val json = JSONObject(text)
        return Auth(
            json.optString("id_token"),
            json.optString("refresh_token", refreshToken),
            json.optString("user_id"),
            ""
        )
    }

    /** Exchanges a Firebase ID token for the worker session cookie. */
    fun startSession(idToken: String) {
        val body = JSONObject().put("idToken", idToken).toString()
        val (code, text) = http("POST", "$BASE/api/session", body, "application/json", 30000)
        if (code !in 200..299) {
            val message = try {
                JSONObject(text).optString("error")
            } catch (e: Exception) {
                ""
            }
            throw ApiException(message.ifBlank { "Could not open a Sora session." })
        }
    }

    @Volatile
    private var sessionAt = 0L

    /** Marks the cached session stale so the next call re-establishes it. */
    fun invalidateSession() {
        sessionAt = 0L
        sessionCookie = null
    }

    /**
     * Makes sure the worker session cookie is in place. Serialised: two screens asking at the
     * same time must not both spend the single-use Firebase refresh token.
     */
    @Synchronized
    fun ensureSession(prefs: Prefs) {
        val token = prefs.refreshToken
        if (token.isEmpty()) throw ApiException(SIGN_IN_REQUIRED)
        if (sessionAt > 0 && System.currentTimeMillis() - sessionAt < 15 * 60_000L) return
        val auth = refresh(token)
        prefs.refreshToken = auth.refreshToken
        startSession(auth.idToken)
        sessionAt = System.currentTimeMillis()
    }

    /** Runs a call with a live session, retrying once if the server says the session expired. */
    fun <T> withSession(prefs: Prefs, call: () -> T): T {
        ensureSession(prefs)
        return try {
            call()
        } catch (e: ApiException) {
            if (e.message != SIGN_IN_REQUIRED) throw e
            invalidateSession()
            ensureSession(prefs)
            call()
        }
    }

    fun send(message: String, history: List<ChatMsg>): String {
        val arr = JSONArray()
        arr.put(JSONObject().put("role", "system").put("content", IDENTITY_PROMPT))
        history.takeLast(12).forEach { msg ->
            if (msg.content.isNotBlank()) {
                arr.put(JSONObject().put("role", msg.role).put("content", msg.content))
            }
        }
        val body = JSONObject().put("message", message).put("history", arr).toString()
        val (code, text) = http("POST", "$BASE/api/chat", body, "application/json", 120000)
        val json = try {
            JSONObject(text)
        } catch (e: Exception) {
            JSONObject()
        }
        if (code == 401 || code in 300..399) throw ApiException(SIGN_IN_REQUIRED)
        if (code !in 200..299) {
            throw ApiException(json.optString("error").ifBlank { "Sora could not answer. Try again." })
        }
        val reply = json.optString("reply")
        if (reply.isBlank()) throw ApiException("Sora sent an empty answer. Try again.")
        return reply
    }

    fun chats(): List<ChatRef> {
        val (code, text) = http("GET", "$BASE/api/chats", null, "application/json", 30000)
        if (code == 401 || code in 300..399) throw ApiException(SIGN_IN_REQUIRED)
        if (code !in 200..299) throw ApiException("Could not load your chats.")
        val arr = try {
            JSONObject(text).optJSONArray("chats")
        } catch (e: Exception) {
            null
        } ?: throw ApiException("Could not load your chats.")
        val out = ArrayList<ChatRef>()
        for (i in 0 until arr.length()) {
            val item = arr.optJSONObject(i) ?: continue
            val id = item.optString("id")
            if (id.isEmpty()) continue
            out.add(ChatRef(id, item.optString("title", "Chat"), item.optLong("updated_at")))
        }
        return out
    }

    fun loadChat(chatId: String): List<ChatMsg> {
        val url = "$BASE/api/chats/" + URLEncoder.encode(chatId, "UTF-8")
        val (code, text) = http("GET", url, null, "application/json", 30000)
        if (code == 401 || code in 300..399) throw ApiException(SIGN_IN_REQUIRED)
        if (code !in 200..299) throw ApiException("Could not open that chat.")
        val arr = try {
            JSONObject(text).optJSONArray("messages")
        } catch (e: Exception) {
            null
        } ?: return emptyList()
        val out = ArrayList<ChatMsg>()
        for (i in 0 until arr.length()) {
            val item = arr.optJSONObject(i) ?: continue
            val content = item.optString("content")
            if (content.isBlank()) continue
            val role = if (item.optString("role") == "assistant") "assistant" else "user"
            out.add(ChatMsg(role, content))
        }
        return out
    }

    fun saveChat(chatId: String, title: String, messages: List<ChatMsg>) {
        val arr = JSONArray()
        messages.forEach { msg ->
            if (msg.content.isNotBlank()) {
                arr.put(JSONObject().put("role", msg.role).put("content", msg.content))
            }
        }
        val body = JSONObject().put("id", chatId).put("title", title).put("messages", arr).toString()
        val (code, _) = http("POST", "$BASE/api/chats", body, "application/json", 30000)
        if (code == 401 || code in 300..399) throw ApiException(SIGN_IN_REQUIRED)
        if (code !in 200..299) throw ApiException("Could not save the chat.")
    }

    fun deleteChat(chatId: String) {
        val url = "$BASE/api/chats/" + URLEncoder.encode(chatId, "UTF-8")
        val (code, _) = http("DELETE", url, null, "application/json", 30000)
        if (code == 401 || code in 300..399) throw ApiException(SIGN_IN_REQUIRED)
        if (code !in 200..299) throw ApiException("Could not delete the chat.")
    }
}
