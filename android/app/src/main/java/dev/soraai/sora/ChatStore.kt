package dev.soraai.sora

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * What this phone already knows: the conversations it has seen, the messages that came back from the
 * server, and any message written while there was no connection. The app opens from here, so no
 * connection means an old conversation rather than a blank screen, and a message written offline is
 * kept instead of lost.
 *
 * Text only. Images are not cached: a base64 picture in this file would be megabytes per message.
 */
class ChatStore(context: Context) {

    private val file = File(context.filesDir, "chat-store.json")

    data class StoredMessage(val role: String, val content: String, val createdAt: Long)

    /** One message waiting for the network, with everything needed to send it later, in order. */
    data class Queued(
        val id: String,
        val chatId: String,
        val text: String,
        val createdAt: Long,
        val fastMode: Boolean,
        val web: Boolean,
        val modelMode: String,
        val chatMode: String?,
        val history: List<StoredMessage>,
        /** How many send attempts have failed, and why the last one did. */
        val attempts: Int = 0,
        val lastError: String = "",
    )

    private fun read(): JSONObject = try {
        if (file.exists()) JSONObject(file.readText()) else JSONObject()
    } catch (e: Exception) {
        JSONObject()
    }

    private fun write(root: JSONObject) {
        try {
            val tmp = File(file.parentFile, file.name + ".tmp")
            tmp.writeText(root.toString())
            if (!tmp.renameTo(file)) {
                file.writeText(root.toString())
                tmp.delete()
            }
        } catch (e: Exception) {
            // A failed write must never break the screen the person is on.
        }
    }

    // ---------- conversations ----------

    @Synchronized
    fun conversations(): List<Api.ChatRef> {
        val root = read()
        val arr = root.optJSONArray("conversations") ?: return emptyList()
        val out = ArrayList<Api.ChatRef>(arr.length())
        for (i in 0 until arr.length()) {
            val o = arr.optJSONObject(i) ?: continue
            val id = o.optString("id")
            if (id.isEmpty()) continue
            out.add(Api.ChatRef(id, o.optString("title"), o.optLong("updatedAt")))
        }
        return out.sortedByDescending { it.updatedAt }
    }

    @Synchronized
    fun rememberConversations(list: List<Api.ChatRef>) {
        if (list.isEmpty()) return
        val root = read()
        val keep = LinkedHashMap<String, Api.ChatRef>()
        for (c in conversations()) keep[c.id] = c
        for (c in list) keep[c.id] = c
        val trimmed = keep.values.sortedByDescending { it.updatedAt }.take(MAX_CONVERSATIONS)
        val arr = JSONArray()
        for (c in trimmed) {
            arr.put(JSONObject().put("id", c.id).put("title", c.title).put("updatedAt", c.updatedAt))
        }
        root.put("conversations", arr)
        write(root)
    }

    @Synchronized
    fun forgetConversation(id: String) {
        val root = read()
        val keep = conversations().filter { it.id != id }
        val arr = JSONArray()
        for (c in keep) {
            arr.put(JSONObject().put("id", c.id).put("title", c.title).put("updatedAt", c.updatedAt))
        }
        root.put("conversations", arr)
        (root.optJSONObject("messages"))?.remove(id)
        write(root)
    }

    @Synchronized
    fun forgetEverything() {
        try {
            file.delete()
        } catch (e: Exception) {
            // Nothing to do: the file is gone or was never there.
        }
    }

    // ---------- messages ----------

    @Synchronized
    fun messages(chatId: String): List<ChatMsg> {
        val arr = read().optJSONObject("messages")?.optJSONArray(chatId) ?: return emptyList()
        val out = ArrayList<ChatMsg>(arr.length())
        for (i in 0 until arr.length()) {
            val o = arr.optJSONObject(i) ?: continue
            val role = o.optString("role")
            if (role.isEmpty()) continue
            out.add(ChatMsg(role, o.optString("content"), createdAt = o.optLong("createdAt")))
        }
        return out
    }

    @Synchronized
    fun rememberMessages(chatId: String, list: List<ChatMsg>) {
        if (chatId.isEmpty()) return
        val root = read()
        val messages = root.optJSONObject("messages") ?: JSONObject()
        val arr = JSONArray()
        val keep = list.filter { it.content.isNotBlank() && !it.pending }.takeLast(MAX_MESSAGES)
        for (m in keep) {
            arr.put(
                JSONObject()
                    .put("role", m.role)
                    .put("content", m.content)
                    .put("createdAt", if (m.createdAt > 0) m.createdAt else System.currentTimeMillis())
            )
        }
        messages.put(chatId, arr)
        root.put("messages", messages)
        write(root)
    }

    /** Appends one answer to a cached conversation, used when a queued message finally goes out. */
    @Synchronized
    fun appendMessage(chatId: String, role: String, content: String) {
        val existing = messages(chatId).toMutableList()
        existing.add(ChatMsg(role, content, createdAt = System.currentTimeMillis()))
        rememberMessages(chatId, existing)
    }

    // ---------- the outbox ----------

    @Synchronized
    fun enqueue(item: Queued) {
        val root = read()
        val arr = root.optJSONArray("outbox") ?: JSONArray()
        // The same id is never queued twice, so a retry cannot send one message two times.
        for (i in 0 until arr.length()) {
            if (arr.optJSONObject(i)?.optString("id") == item.id) return
        }
        val history = JSONArray()
        for (m in item.history) {
            history.put(JSONObject().put("role", m.role).put("content", m.content).put("createdAt", m.createdAt))
        }
        arr.put(
            JSONObject()
                .put("id", item.id)
                .put("chatId", item.chatId)
                .put("text", item.text)
                .put("createdAt", item.createdAt)
                .put("fastMode", item.fastMode)
                .put("web", item.web)
                .put("modelMode", item.modelMode)
                .put("chatMode", item.chatMode ?: "")
                .put("attempts", item.attempts)
                .put("lastError", item.lastError)
                .put("history", history)
        )
        root.put("outbox", arr)
        write(root)
    }

    @Synchronized
    fun queued(): List<Queued> {
        val arr = read().optJSONArray("outbox") ?: return emptyList()
        val out = ArrayList<Queued>(arr.length())
        for (i in 0 until arr.length()) {
            val o = arr.optJSONObject(i) ?: continue
            val id = o.optString("id")
            if (id.isEmpty()) continue
            val history = ArrayList<StoredMessage>()
            val h = o.optJSONArray("history")
            if (h != null) {
                for (j in 0 until h.length()) {
                    val m = h.optJSONObject(j) ?: continue
                    history.add(StoredMessage(m.optString("role"), m.optString("content"), m.optLong("createdAt")))
                }
            }
            out.add(
                Queued(
                    id = id,
                    chatId = o.optString("chatId"),
                    text = o.optString("text"),
                    createdAt = o.optLong("createdAt"),
                    fastMode = o.optBoolean("fastMode", true),
                    web = o.optBoolean("web", false),
                    modelMode = o.optString("modelMode"),
                    chatMode = o.optString("chatMode").ifBlank { null },
                    history = history,
                    attempts = o.optInt("attempts", 0),
                    lastError = o.optString("lastError"),
                )
            )
        }
        return out.sortedBy { it.createdAt }
    }

    @Synchronized
    fun queuedFor(chatId: String): List<Queued> = queued().filter { it.chatId == chatId }

    @Synchronized
    fun queuedCount(): Int = queued().size

    /** Items that have failed at least once, so the screen can say so instead of looking stuck. */
    @Synchronized
    fun failingCount(): Int = queued().count { it.attempts > 0 }

    /** Records one failed attempt, with the reason the server or the network gave. */
    @Synchronized
    fun noteAttempt(id: String, error: String) {
        val root = read()
        val arr = root.optJSONArray("outbox") ?: return
        for (i in 0 until arr.length()) {
            val o = arr.optJSONObject(i) ?: continue
            if (o.optString("id") != id) continue
            o.put("attempts", o.optInt("attempts", 0) + 1)
            o.put("lastError", error.take(200))
        }
        root.put("outbox", arr)
        write(root)
    }

    /** Clears the attempt counters so a person can try again by hand. */
    @Synchronized
    fun resetAttempts() {
        val root = read()
        val arr = root.optJSONArray("outbox") ?: return
        for (i in 0 until arr.length()) {
            val o = arr.optJSONObject(i) ?: continue
            o.put("attempts", 0)
            o.put("lastError", "")
        }
        root.put("outbox", arr)
        write(root)
    }

    /** Drops one item from the outbox. Called only after the server has taken it. */
    @Synchronized
    fun dequeue(id: String) {
        val root = read()
        val arr = root.optJSONArray("outbox") ?: return
        val keep = JSONArray()
        for (i in 0 until arr.length()) {
            val o = arr.optJSONObject(i) ?: continue
            if (o.optString("id") != id) keep.put(o)
        }
        root.put("outbox", keep)
        write(root)
    }

    /** The server took this message: take it out of the outbox and keep the answer beside it. */
    @Synchronized
    fun complete(id: String, chatId: String, answer: String) {
        dequeue(id)
        if (chatId.isNotEmpty() && answer.isNotBlank()) appendMessage(chatId, "assistant", answer)
    }

    private companion object {
        const val MAX_CONVERSATIONS = 60
        const val MAX_MESSAGES = 200
    }
}
