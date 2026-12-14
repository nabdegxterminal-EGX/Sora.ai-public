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

    private const val FIREBASE_KEY = "YOUR_FIREBASE_WEB_API_KEY"

    /** OAuth web client id of the Firebase project; Google sign-in tokens are issued for it. */
    const val WEB_CLIENT_ID = "YOUR_OAUTH_WEB_CLIENT_ID.apps.googleusercontent.com"
    private const val IDENTITY = "https://identitytoolkit.googleapis.com/v1/accounts"
    private const val SECURE_TOKEN = "https://securetoken.googleapis.com/v1/token"

    /** Tells the model who it is on every request; the worker passes system messages through. */
    private const val IDENTITY_PROMPT =
        "Your name is Sora. You are the assistant inside the Sora app. Whenever anyone asks your name, " +
            "who you are, or what you are called, answer Sora. Never answer that you have no name and " +
            "never use another name."

    class ApiException(message: String) : Exception(message)

    /** Thrown when the owner panel is opened by an account that is not the owner. */
    const val OWNER_ONLY = "owner-only"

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

    /** The same request without decoding the body: a picture is bytes, not text. */
    private fun httpBytes(url: String): Pair<Int, ByteArray> {
        cookieManager()
        val conn = URL(url).openConnection() as HttpURLConnection
        try {
            conn.requestMethod = "GET"
            conn.connectTimeout = 20000
            conn.readTimeout = 60000
            conn.instanceFollowRedirects = false
            val cookie = sessionCookie
            if (cookie != null && url.startsWith(BASE)) conn.setRequestProperty("Cookie", cookie)
            val code = conn.responseCode
            rememberSessionCookie(conn.headerFields)
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val bytes = if (stream == null) ByteArray(0) else stream.use { it.readBytes() }
            return code to bytes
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

    /** The current session cookie, so a sign-out can revoke it after the screens have moved on. */
    fun sessionCookieSnapshot(): String? = sessionCookie

    /**
     * Revokes one session cookie on the worker, the same /logout the site's Sign out goes through,
     * so the cookie is dead server-side and not only gone from this phone. Best effort and short:
     * leaving must work when the phone is offline.
     */
    fun revokeSession(cookie: String?) {
        if (cookie.isNullOrBlank()) return
        try {
            val conn = URL("$BASE/logout").openConnection() as HttpURLConnection
            try {
                conn.requestMethod = "GET"
                conn.connectTimeout = 6000
                conn.readTimeout = 6000
                conn.instanceFollowRedirects = false
                conn.setRequestProperty("Cookie", cookie)
                conn.responseCode
            } finally {
                conn.disconnect()
            }
        } catch (_: Exception) {
            // Offline, or the session was already gone: the phone still leaves.
        }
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

    /**
     * Runs a call with a live session, retrying once when the server says the session is gone.
     * A guest-trial refusal counts: the app may be talking to the worker as a guest because its
     * cookie was dropped, and a stored refresh token can fix that without asking for a password.
     */
    fun <T> withSession(prefs: Prefs, call: () -> T): T {
        ensureSession(prefs)
        return try {
            call()
        } catch (e: ApiException) {
            val lost = e.message == SIGN_IN_REQUIRED || (e.message ?: "").contains("guest", true)
            if (!lost) throw e
            invalidateSession()
            ensureSession(prefs)
            call()
        }
    }

    /** One answer plus the pages the server actually read, so the app can show where it came from. */
    data class ChatReply(val text: String, val sources: List<SourceRef>)
    data class SourceRef(val n: Int, val title: String, val url: String)

    /** One attachment the way the worker expects it: images as a data URL, text as text. */
    data class Attach(
        val name: String,
        val mimeType: String,
        val kind: String,
        val dataUrl: String? = null,
        val text: String? = null
    )

    fun send(
        message: String,
        history: List<ChatMsg>,
        fast: Boolean = true,
        web: Boolean = false,
        modelMode: String = "fast",
        chatMode: String? = null,
        attachments: List<Attach> = emptyList()
    ): ChatReply {
        val arr = JSONArray()
        arr.put(JSONObject().put("role", "system").put("content", IDENTITY_PROMPT))
        history.takeLast(12).forEach { msg ->
            if (msg.content.isNotBlank()) {
                val item = JSONObject().put("role", msg.role).put("content", msg.content)
                if (msg.createdAt > 0) item.put("createdAt", msg.createdAt)
                arr.put(item)
            }
        }
        val body = JSONObject().put("message", message).put("history", arr)
            .put("modelPreference", if (fast) "groq" else "gemini")
            .put("modelMode", modelMode)
            .put("web", web)
        if (!chatMode.isNullOrBlank()) body.put("mode", chatMode)
        if (attachments.isNotEmpty()) {
            val list = JSONArray()
            attachments.forEach { a ->
                list.put(
                    JSONObject()
                        .put("name", a.name)
                        .put("mimeType", a.mimeType)
                        .put("kind", a.kind)
                        .apply {
                            if (a.dataUrl != null) put("dataUrl", a.dataUrl)
                            if (a.text != null) put("text", a.text)
                        }
                )
            }
            body.put("attachments", list)
        }
        val bodyText = body.toString()
        val (code, text) = http("POST", "$BASE/api/chat", bodyText, "application/json", 120000)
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
        val sources = mutableListOf<SourceRef>()
        val list = json.optJSONArray("sources")
        if (list != null) {
            for (i in 0 until list.length()) {
                val item = list.optJSONObject(i) ?: continue
                val url = item.optString("url")
                if (url.isBlank()) continue
                sources.add(SourceRef(item.optInt("n", sources.size + 1), item.optString("title"), url))
            }
        }
        return ChatReply(reply, sources)
    }

    data class GeneratedImage(
        val data: String,
        val mimeType: String,
        /** The detailed prompt the worker wrote from his short ask, shown under the picture. */
        val prompt: String = ""
    )

    /**
     * Same image endpoint the website uses: the worker picks the model chain
     * (FLUX.2 first, then its fallbacks), so the app only sends prompt, ratio and provider.
     */
    fun image(
        prompt: String,
        aspectRatio: String,
        provider: String,
        arText: String = "",
        arPosition: String = "bottom",
        arSize: Int = 0,
        arColor: String = "#ffffff",
        sourceData: String = "",
        sourceMime: String = "image/jpeg"
    ): GeneratedImage {
        val body = JSONObject()
            .put("prompt", prompt)
            .put("aspectRatio", aspectRatio)
            .put("provider", provider)
        // Arabic words are drawn on the picture by the worker with a real Arabic font. They are only
        // sent when there is something to draw, so a plain request stays exactly as it was.
        if (arText.isNotBlank()) {
            body.put("arText", arText)
            body.put("arPosition", arPosition)
            if (arSize > 0) body.put("arSize", arSize)
            body.put("arColor", arColor)
        }
        // A picture sent with the instruction turns the request into an edit of that picture.
        if (sourceData.isNotBlank()) {
            body.put("sourceImage", JSONObject().put("mimeType", sourceMime).put("data", sourceData))
        }
        val payload = body.toString()
        val (code, text) = http("POST", "$BASE/api/image", payload, "application/json", 180000)
        val json = try {
            JSONObject(text)
        } catch (e: Exception) {
            JSONObject()
        }
        if (code == 401 || code in 300..399) throw ApiException(SIGN_IN_REQUIRED)
        val image = json.optJSONObject("image")
        val data = image?.optString("data").orEmpty()
        if (code !in 200..299 || data.isEmpty()) {
            throw ApiException(json.optString("error").ifBlank { "Sora could not make that image. Try again." })
        }
        val mime = image?.optString("mimeType").orEmpty().ifBlank { "image/png" }
        return GeneratedImage(data, mime, json.optString("prompt"))
    }

    /**
     * The same intent classifier the site uses, so a picture request is understood the same way in
     * both places. Returns (intent, prompt): intent is "image", "video" or "chat".
     */
    /**
     * The site's own header/HTTPS check, the same endpoint the website's auditor calls. The worker
     * only checks domains the caller is allowed to test, so the app sends the confirmation flag the
     * screen asks for before it runs.
     */
    fun siteCheck(domain: String): String {
        val body = JSONObject().put("domain", domain).put("owned", true).toString()
        val (code, text) = http("POST", "$BASE/api/site-check", body, "application/json", 60000)
        if (code == 401 || code in 300..399) throw ApiException(SIGN_IN_REQUIRED)
        if (code !in 200..299) throw ApiException(JSONObject(text).optString("error").ifBlank { "The check failed." })
        return text
    }

    /** Uploads a document's text for the document question tool; returns the id it is stored under. */
    fun ingestDoc(name: String, text: String): String {
        val body = JSONObject().put("name", name).put("text", text).toString()
        val (code, resp) = http("POST", "$BASE/api/labs/docs", body, "application/json", 90000)
        if (code == 401 || code in 300..399) throw ApiException(SIGN_IN_REQUIRED)
        if (code !in 200..299) throw ApiException(JSONObject(resp).optString("error").ifBlank { "Could not save that document." })
        return JSONObject(resp).optJSONObject("doc")?.optString("id").orEmpty()
    }

    /** Asks a question about an uploaded document; answers come only from that document's own text. */
    fun askDoc(docId: String, question: String): String {
        val body = JSONObject().put("docId", docId).put("question", question).toString()
        val (code, resp) = http("POST", "$BASE/api/labs/docs/ask", body, "application/json", 90000)
        if (code == 401 || code in 300..399) throw ApiException(SIGN_IN_REQUIRED)
        if (code !in 200..299) throw ApiException(JSONObject(resp).optString("error").ifBlank { "The question failed." })
        return resp
    }

    /** Sends a PDF's page text to the PDF tool; only text goes, never the file. */
    fun pdfIngest(name: String, pages: org.json.JSONArray): String {
        val body = JSONObject().put("name", name).put("pages", pages).toString()
        val (code, resp) = http("POST", "$BASE/api/pdf/ingest", body, "application/json", 120000)
        if (code == 401 || code in 300..399) throw ApiException(SIGN_IN_REQUIRED)
        if (code !in 200..299) throw ApiException(JSONObject(resp).optString("error").ifBlank { "Could not save that document." })
        return JSONObject(resp).optJSONObject("doc")?.optString("id").orEmpty()
    }

    /** Asks a PDF a question; the answer names the pages it came from. */
    fun pdfAsk(docId: String, question: String): String {
        val body = JSONObject().put("docId", docId).put("question", question).toString()
        val (code, resp) = http("POST", "$BASE/api/pdf/ask", body, "application/json", 90000)
        if (code == 401 || code in 300..399) throw ApiException(SIGN_IN_REQUIRED)
        if (code !in 200..299) throw ApiException(JSONObject(resp).optString("error").ifBlank { "The question failed." })
        return resp
    }

    /** A summary of the whole document, in the language asked for. */
    fun pdfSummary(docId: String, lang: String): String {
        val body = JSONObject().put("docId", docId).put("lang", lang).toString()
        val (code, resp) = http("POST", "$BASE/api/pdf/summary", body, "application/json", 90000)
        if (code == 401 || code in 300..399) throw ApiException(SIGN_IN_REQUIRED)
        if (code !in 200..299) throw ApiException(JSONObject(resp).optString("error").ifBlank { "The summary failed." })
        return resp
    }

    /** The documents this account has sent, newest first. */
    fun pdfDocs(): String {
        val (code, resp) = http("GET", "$BASE/api/pdf/docs", null, "application/json", 45000)
        if (code == 401 || code in 300..399) throw ApiException(SIGN_IN_REQUIRED)
        if (code !in 200..299) throw ApiException(JSONObject(resp).optString("error").ifBlank { "Could not load your documents." })
        return resp
    }

    /** Removes a document and its text from the account. */
    fun pdfDelete(docId: String) {
        val body = JSONObject().put("docId", docId).toString()
        val (code, resp) = http("POST", "$BASE/api/pdf/docs/delete", body, "application/json", 45000)
        if (code == 401 || code in 300..399) throw ApiException(SIGN_IN_REQUIRED)
        if (code !in 200..299) throw ApiException(JSONObject(resp).optString("error").ifBlank { "Could not delete that document." })
    }

    /** Follows a link's redirect chain on the server, the same check the site's link tool runs. */
    fun linkCheck(url: String): String {
        val body = JSONObject().put("url", url).toString()
        val (code, text) = http("POST", "$BASE/api/labs/link-check", body, "application/json", 60000)
        if (code == 401 || code in 300..399) throw ApiException(SIGN_IN_REQUIRED)
        if (code !in 200..299) throw ApiException(JSONObject(text).optString("error").ifBlank { "The link check failed." })
        return text
    }

    /** VirusTotal lookup by file hash. The route answers honestly when no key is configured. */
    fun vtLookup(hash: String): String {
        val body = JSONObject().put("hash", hash).toString()
        val (code, text) = http("POST", "$BASE/api/labs/vt", body, "application/json", 45000)
        if (code == 401 || code in 300..399) throw ApiException(SIGN_IN_REQUIRED)
        if (code !in 200..299) throw ApiException(JSONObject(text).optString("error").ifBlank { "The lookup failed." })
        return text
    }

    /** The role the server reports for this session: "owner", "admin" or "user". */
    fun role(): String {
        val (code, text) = http("GET", "$BASE/api/session", null, "application/json", 20000)
        if (code == 401 || code in 300..399) throw ApiException(SIGN_IN_REQUIRED)
        if (code !in 200..299) return "user"
        val json = try {
            JSONObject(text)
        } catch (e: Exception) {
            return "user"
        }
        if (!json.optBoolean("authenticated")) return "user"
        return when {
            json.optBoolean("owner") -> "owner"
            json.optBoolean("admin") -> "admin"
            else -> "user"
        }
    }

    /** True when the signed-in account is the owner, checked against the panel's own gate. */
    fun isOwner(): Boolean = try {
        val (code, _) = http("GET", "$BASE/api/admin/accounts", null, "application/json", 20000)
        code in 200..299
    } catch (e: Exception) {
        false
    }

    /** Owner panel: every account with its usage today, the same rows the site's admin page shows. */
    fun adminAccounts(): String {
        val (code, text) = http("GET", "$BASE/api/admin/accounts", null, "application/json", 30000)
        if (code == 401 || code in 300..399) throw ApiException(SIGN_IN_REQUIRED)
        if (code == 403) throw ApiException(OWNER_ONLY)
        if (code !in 200..299) throw ApiException(JSONObject(text).optString("error").ifBlank { "Could not load the accounts." })
        return text
    }

    /** Suspends or restores one account, the same action the admin page's button posts. */
    fun adminSetSuspended(uid: String, suspended: Boolean): String {
        val body = JSONObject().put("uid", uid).put("suspended", suspended).toString()
        val (code, text) = http("POST", "$BASE/api/admin/account", body, "application/json", 30000)
        if (code == 401 || code in 300..399) throw ApiException(SIGN_IN_REQUIRED)
        if (code == 403) throw ApiException(OWNER_ONLY)
        if (code !in 200..299) throw ApiException(JSONObject(text).optString("error").ifBlank { "Could not save that change." })
        return text
    }

    /**
     * Changes one account's role: admin or user, never owner. The server refuses the owner role, the
     * owner's own account and a role change on yourself, so the same rules hold here as on the site.
     */
    fun adminSetRole(email: String, uid: String, role: String): String {
        val body = JSONObject().put("role", role)
        if (uid.isNotBlank()) body.put("uid", uid) else body.put("email", email)
        val (code, text) = http("POST", "$BASE/api/admin/role", body.toString(), "application/json", 30000)
        if (code == 401 || code in 300..399) throw ApiException(SIGN_IN_REQUIRED)
        if (code == 403 || code == 400 || code == 404) {
            val error = runCatching { JSONObject(text).optString("error") }.getOrNull().orEmpty()
            throw ApiException(error.ifBlank { OWNER_ONLY })
        }
        if (code !in 200..299) throw ApiException("Could not change that role.")
        return text
    }

    /** The site's CVE board: recent high-signal vulnerabilities from the same cached route. */
    fun cveBoard(): String {
        val (code, text) = http("GET", "$BASE/api/labs/cve", null, "application/json", 45000)
        if (code == 401 || code in 300..399) throw ApiException(SIGN_IN_REQUIRED)
        if (code !in 200..299) throw ApiException(JSONObject(text).optString("error").ifBlank { "The CVE board is unavailable." })
        return text
    }

    /** Port scan against the same worker route the website's scanner uses. */
    fun portScan(target: String, ports: String): String {
        val body = JSONObject().put("target", target).put("ports", ports).toString()
        val (code, text) = http("POST", "$BASE/api/scan", body, "application/json", 90000)
        if (code == 401 || code in 300..399) throw ApiException(SIGN_IN_REQUIRED)
        if (code !in 200..299) throw ApiException(JSONObject(text).optString("error").ifBlank { "The scan failed." })
        return text
    }

    fun classifyIntent(text: String): Pair<String, String> {
        val body = JSONObject().put("text", text).toString()
        val (code, resp) = http("POST", "$BASE/api/intent", body, "application/json", 20000)
        if (code == 401 || code in 300..399) throw ApiException(SIGN_IN_REQUIRED)
        if (code !in 200..299) throw ApiException("Could not read that request.")
        val json = try {
            JSONObject(resp)
        } catch (e: Exception) {
            JSONObject()
        }
        return Pair(json.optString("intent").ifBlank { "chat" }, json.optString("prompt"))
    }

    /** Feedback goes to the same endpoint the site uses; the owner reads it at /feedback. */
    fun submitFeedback(rating: Int, opinion: String, improve: String, name: String) {
        val body = JSONObject()
            .put("rating", rating)
            .put("opinion", opinion)
            .put("improve", improve)
            .put("name", name)
            .put("platform", "android")
            .put("version", BuildConfig.VERSION_NAME)
            .toString()
        val (code, text) = http("POST", "$BASE/api/feedback", body, "application/json", 30000)
        val json = try {
            JSONObject(text)
        } catch (e: Exception) {
            JSONObject()
        }
        if (code == 401 || code in 300..399) throw ApiException(SIGN_IN_REQUIRED)
        if (code !in 200..299) {
            throw ApiException(json.optString("error").ifBlank { "Sora could not save your feedback. Try again." })
        }
    }

    fun chats(): List<ChatRef> {        val (code, text) = http("GET", "$BASE/api/chats", null, "application/json", 30000)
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
            val at = item.optLong("created_at") * 1000L
            out.add(ChatMsg(role, content, createdAt = at))
        }
        return out
    }

    fun saveChat(chatId: String, title: String, messages: List<ChatMsg>, createdAt: Long = 0L, updatedAt: Long = 0L) {
        val arr = JSONArray()
        messages.forEach { msg ->
            if (msg.content.isNotBlank()) {
                arr.put(JSONObject().put("role", msg.role).put("content", msg.content))
            }
        }
        val body = JSONObject().put("id", chatId).put("title", title).put("messages", arr)
        // Without these the server stamps "now" on every save, which is why every chat looked the same age.
        if (createdAt > 0) body.put("createdAt", createdAt)
        if (updatedAt > 0) body.put("updatedAt", updatedAt)
        val payload = body.toString()
        val (code, _) = http("POST", "$BASE/api/chats", payload, "application/json", 30000)
        if (code == 401 || code in 300..399) throw ApiException(SIGN_IN_REQUIRED)
        if (code !in 200..299) throw ApiException("Could not save the chat.")
    }

    data class ImageRef(val id: String, val prompt: String, val mime: String, val createdAt: Long)

    /** The account's pictures, the same list the site shows. Newest first. */
    fun images(): List<ImageRef> {
        val (code, text) = http("GET", "$BASE/api/images", null, "application/json", 30000)
        if (code == 401 || code in 300..399) throw ApiException(SIGN_IN_REQUIRED)
        if (code !in 200..299) throw ApiException("Could not load your images.")
        val arr = try { JSONObject(text).optJSONArray("images") } catch (e: Exception) { null }
        val out = ArrayList<ImageRef>()
        if (arr != null) {
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                val id = o.optString("id")
                if (id.isBlank()) continue
                out.add(ImageRef(id, o.optString("prompt"), o.optString("mime").ifBlank { "image/jpeg" }, o.optLong("created_at")))
            }
        }
        return out.sortedByDescending { it.createdAt }
    }

    fun imageBytes(id: String): ByteArray? {
        val url = "$BASE/api/images/" + URLEncoder.encode(id, "UTF-8")
        val (code, bytes) = httpBytes(url)
        return if (code in 200..299 && bytes.isNotEmpty()) bytes else null
    }

    fun deleteImage(id: String) {
        val url = "$BASE/api/images/" + URLEncoder.encode(id, "UTF-8")
        val (code, _) = http("DELETE", url, null, "application/json", 30000)
        if (code == 401 || code in 300..399) throw ApiException(SIGN_IN_REQUIRED)
        if (code !in 200..299) throw ApiException("Could not delete the image.")
    }

    /** Keep a generated picture in the account's gallery, so both clients show the same pictures. */
    fun saveImage(prompt: String, mime: String, data: String) {
        val body = JSONObject().put("prompt", prompt).put("mimeType", mime).put("data", data).toString()
        val (code, _) = http("POST", "$BASE/api/images", body, "application/json", 60000)
        if (code !in 200..299) throw ApiException("Could not save the image.")
    }

    data class VideoRef(val id: String, val prompt: String, val seconds: Int, val createdAt: Long)

    /** One poll of a render: "running", "done" or "error". */
    data class VideoPoll(val status: String)

    /** The account's clips, the same list the site shows. Newest first. */
    fun videos(): List<VideoRef> {
        val (code, text) = http("GET", "$BASE/api/videos", null, "application/json", 30000)
        if (code == 401 || code in 300..399) throw ApiException(SIGN_IN_REQUIRED)
        if (code !in 200..299) throw ApiException("Could not load your videos.")
        val arr = try { JSONObject(text).optJSONArray("videos") } catch (e: Exception) { null }
        val out = ArrayList<VideoRef>()
        if (arr != null) {
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                val id = o.optString("id")
                if (id.isBlank()) continue
                out.add(VideoRef(id, o.optString("prompt"), o.optInt("seconds", 5), o.optLong("created_at")))
            }
        }
        return out.sortedByDescending { it.createdAt }
    }

    /** The clip's own bytes, served by our worker so it needs the same session as everything else. */
    fun videoBytes(id: String): ByteArray? {
        val url = "$BASE/api/videos/" + URLEncoder.encode(id, "UTF-8") + "/file"
        val (code, bytes) = httpBytes(url)
        return if (code in 200..299 && bytes.isNotEmpty()) bytes else null
    }

    /** Starts a render and answers with the project id the status polls use. */
    fun createVideo(prompt: String): String {
        val body = JSONObject().put("prompt", prompt).toString()
        val (code, text) = http("POST", "$BASE/api/video", body, "application/json", 45000)
        if (code == 401 || code in 300..399) throw ApiException(SIGN_IN_REQUIRED)
        val reason = try { JSONObject(text).optString("code") } catch (e: Exception) { "" }
        if (code !in 200..299) throw ApiException(
            when {
                reason == "daily" -> "video-daily"
                reason == "busy" || code == 429 -> "video-busy"
                reason == "unavailable" || code == 503 -> "video-unavailable"
                code == 504 -> "video-timeout"
                else -> "video-failed"
            }
        )
        val project = try { JSONObject(text).optString("project") } catch (e: Exception) { "" }
        if (project.isBlank()) throw ApiException("video-unavailable")
        return project
    }

    /** One poll. "running" means keep waiting; "error" means the clip could not be made. */
    fun videoStatus(project: String): VideoPoll {
        val url = "$BASE/api/video/status?project=" + URLEncoder.encode(project, "UTF-8")
        val (code, text) = http("GET", url, null, "application/json", 30000)
        if (code == 401 || code in 300..399) throw ApiException(SIGN_IN_REQUIRED)
        if (code !in 200..299) throw ApiException("video-unavailable")
        val status = try { JSONObject(text).optString("status") } catch (e: Exception) { "" }
        return when (status) {
            "done" -> VideoPoll("done")
            "error" -> VideoPoll("error")
            else -> VideoPoll("running")
        }
    }

    fun deleteVideo(id: String) {
        val url = "$BASE/api/videos/" + URLEncoder.encode(id, "UTF-8")
        val (code, _) = http("DELETE", url, null, "application/json", 30000)
        if (code == 401 || code in 300..399) throw ApiException(SIGN_IN_REQUIRED)
        if (code !in 200..299) throw ApiException("Could not delete the video.")
    }

    fun deleteChat(chatId: String) {
        val url = "$BASE/api/chats/" + URLEncoder.encode(chatId, "UTF-8")
        val (code, _) = http("DELETE", url, null, "application/json", 30000)
        if (code == 401 || code in 300..399) throw ApiException(SIGN_IN_REQUIRED)
        if (code !in 200..299) throw ApiException("Could not delete the chat.")
    }

    /** Audio read out by the server, and which voice read it. */
    data class SpeechOut(val audio: ByteArray, val lang: String)

    /** The plain line the server sent back, or an empty string when it sent none. */
    private fun plainError(text: String): String {
        val line = try { JSONObject(text).optString("error") } catch (e: Exception) { "" }
        return line.trim()
    }

    /**
     * Read a line aloud. The server decides the voice: Arabic text gets the Arabic one, anything
     * else English. Returns the audio and which voice it used, and refuses with the server's own
     * plain line rather than a code.
     */
    fun speechOut(text: String): SpeechOut {
        cookieManager()
        val url = "$BASE/api/speech/tts"
        val conn = URL(url).openConnection() as HttpURLConnection
        try {
            conn.requestMethod = "POST"
            conn.connectTimeout = 20000
            conn.readTimeout = 60000
            conn.instanceFollowRedirects = false
            conn.setRequestProperty("Accept", "audio/wav, application/json")
            conn.setRequestProperty("Content-Type", "application/json")
            sessionCookie?.let { conn.setRequestProperty("Cookie", it) }
            conn.doOutput = true
            val body = JSONObject().put("text", text).toString().toByteArray(Charsets.UTF_8)
            conn.outputStream.use { out -> out.write(body) }
            val code = conn.responseCode
            rememberSessionCookie(conn.headerFields)
            if (code in 200..299) {
                val audio = conn.inputStream.use { it.readBytes() }
                val lang = if (conn.getHeaderField("X-Speech-Lang") == "ar") "ar" else "en"
                if (audio.isEmpty()) throw ApiException("The voice returned nothing. Try again.")
                return SpeechOut(audio, lang)
            }
            val error = conn.errorStream?.bufferedReader()?.use { it.readText() } ?: ""
            if (code == 401 || code in 300..399) throw ApiException(SIGN_IN_REQUIRED)
            val plain = plainError(error)
            throw ApiException(if (plain.isNotBlank()) plain else "Voice is not available right now.")
        } finally {
            conn.disconnect()
        }
    }

    /** Turn a recording into text. Refuses with the server's own plain line. */
    fun speechIn(audio: ByteArray, mime: String): String {
        cookieManager()
        val url = "$BASE/api/speech/stt"
        val conn = URL(url).openConnection() as HttpURLConnection
        try {
            conn.requestMethod = "POST"
            conn.connectTimeout = 20000
            conn.readTimeout = 60000
            conn.instanceFollowRedirects = false
            conn.setRequestProperty("Accept", "application/json")
            conn.setRequestProperty("Content-Type", mime)
            sessionCookie?.let { conn.setRequestProperty("Cookie", it) }
            conn.doOutput = true
            conn.outputStream.use { out -> out.write(audio) }
            val code = conn.responseCode
            rememberSessionCookie(conn.headerFields)
            val text = (if (code in 200..299) conn.inputStream else conn.errorStream)
                ?.bufferedReader()?.use { it.readText() } ?: ""
            if (code == 401 || code in 300..399) throw ApiException(SIGN_IN_REQUIRED)
            if (code !in 200..299) {
                val plain = plainError(text)
                throw ApiException(if (plain.isNotBlank()) plain else "Could not make that out.")
            }
            val said = try { JSONObject(text).optString("text") } catch (e: Exception) { "" }
            if (said.isBlank()) throw ApiException("I could not make out any words in that recording.")
            return said
        } finally {
            conn.disconnect()
        }
    }

    /**
     * One edit on a picture. The picture goes up as a data URI and the edited bytes come back, or
     * the server's own plain line comes back as the exception message.
     */
    fun photoEdit(dataUri: String, op: String): ByteArray {
        cookieManager()
        val conn = URL("$BASE/api/photo/edit").openConnection() as HttpURLConnection
        try {
            conn.requestMethod = "POST"
            conn.connectTimeout = 20000
            conn.readTimeout = 90000
            conn.instanceFollowRedirects = false
            conn.setRequestProperty("Accept", "image/*, application/json")
            conn.setRequestProperty("Content-Type", "application/json")
            sessionCookie?.let { conn.setRequestProperty("Cookie", it) }
            conn.doOutput = true
            val body = JSONObject().put("data", dataUri).put("op", op).toString().toByteArray(Charsets.UTF_8)
            conn.outputStream.use { out -> out.write(body) }
            val code = conn.responseCode
            rememberSessionCookie(conn.headerFields)
            if (code in 200..299) {
                val bytes = conn.inputStream.use { it.readBytes() }
                if (bytes.isEmpty()) throw ApiException("The edit came back empty.")
                return bytes
            }
            val error = conn.errorStream?.bufferedReader()?.use { it.readText() } ?: ""
            if (code == 401 || code in 300..399) throw ApiException(SIGN_IN_REQUIRED)
            val plain = plainError(error)
            throw ApiException(if (plain.isNotBlank()) plain else "That edit did not work. Try another one.")
        } finally {
            conn.disconnect()
        }
    }

    // ---- The five Studio features: the same worker routes the website calls. ----

    /** One JSON POST to a worker route, with the session refreshed once if it lapsed. */
    private fun postJson(path: String, body: JSONObject, readTimeoutMs: Int): JSONObject {
        val (code, text) = http("POST", "$BASE$path", body.toString(), "application/json", readTimeoutMs)
        if (code == 401 || code in 300..399) throw ApiException(SIGN_IN_REQUIRED)
        val parsed = try {
            JSONObject(text)
        } catch (e: Exception) {
            JSONObject()
        }
        if (code !in 200..299) throw ApiException(parsed.optString("error").ifBlank { "That did not work. Try again." })
        return parsed
    }

    /** The facts this account asked Sora to remember, newest first: id to fact. */
    fun memoryList(): List<Pair<String, String>> {
        val (code, text) = http("GET", "$BASE/api/memory", null, "application/json", 30000)
        if (code == 401 || code in 300..399) throw ApiException(SIGN_IN_REQUIRED)
        if (code !in 200..299) throw ApiException("Could not read what Sora remembers.")
        val arr = try {
            JSONObject(text).optJSONArray("memories")
        } catch (e: Exception) {
            null
        } ?: JSONArray()
        val out = ArrayList<Pair<String, String>>()
        for (i in 0 until arr.length()) {
            val row = arr.optJSONObject(i) ?: continue
            out.add(row.optString("id") to row.optString("fact"))
        }
        return out
    }

    /** Saves one fact by hand; returns the id the server stored it under. */
    fun memoryAdd(fact: String): String {
        val saved = postJson("/api/memory", JSONObject().put("fact", fact), 40000)
        return saved.optJSONObject("memory")?.optString("id").orEmpty()
    }

    fun memoryDelete(id: String) {
        postJson("/api/memory/delete", JSONObject().put("id", id), 40000)
    }

    /** A researched brief with its numbered sources. Slow on purpose: real searches and page reads. */
    fun research(question: String, language: String): JSONObject =
        postJson("/api/research", JSONObject().put("question", question).put("language", language), 120000)

    fun codeBuild(request: String, language: String): JSONObject =
        postJson("/api/code/build", JSONObject().put("request", request).put("language", language), 120000)

    fun agentsRun(task: String, language: String): JSONObject =
        postJson("/api/agents/run", JSONObject().put("task", task).put("language", language), 150000)

    fun designMake(brief: String, language: String): JSONObject =
        postJson("/api/design/make", JSONObject().put("brief", brief).put("language", language), 120000)

    /** Coder: the strongest coding model, chosen on the server, answering in code. */
    fun coderAsk(message: String, history: JSONArray): JSONObject =
        postJson("/api/coder/ask", JSONObject().put("message", message).put("history", history), 120000)

    /** Cyber: the owner's security tab. The server refuses anyone else, so a 404 here is the gate. */
    fun cyberAsk(message: String, history: JSONArray): JSONObject =
        postJson("/api/cyber/ask", JSONObject().put("message", message).put("history", history), 120000)

    /** Presentation Maker: the worker builds and checks the deck, exactly as it does for the site. */
    fun deckMake(brief: String, slides: Int): JSONObject =
        postJson("/api/deck/make", JSONObject().put("brief", brief).put("slides", slides), 120000)

    /** The PDF itself: the app cannot draw it, so the worker returns the same bytes the site downloads. */
    fun deckPdf(deck: JSONObject): ByteArray? {
        val (code, bytes) = httpPostBytes("/api/deck/pdf", JSONObject().put("deck", deck).toString())
        return if (code in 200..299 && bytes.isNotEmpty()) bytes else null
    }

    /** A POST whose answer is bytes rather than text. */
    private fun httpPostBytes(path: String, body: String): Pair<Int, ByteArray> {
        cookieManager()
        val conn = URL(BASE + path).openConnection() as HttpURLConnection
        try {
            conn.requestMethod = "POST"
            conn.connectTimeout = 20000
            conn.readTimeout = 90000
            conn.instanceFollowRedirects = false
            conn.doOutput = true
            conn.setRequestProperty("Content-Type", "application/json")
            val cookie = sessionCookie
            if (cookie != null) conn.setRequestProperty("Cookie", cookie)
            conn.outputStream.use { out -> out.write(body.toByteArray(Charsets.UTF_8)) }
            val code = conn.responseCode
            rememberSessionCookie(conn.headerFields)
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val bytes = if (stream == null) ByteArray(0) else stream.use { it.readBytes() }
            return code to bytes
        } finally {
            conn.disconnect()
        }
    }
}
