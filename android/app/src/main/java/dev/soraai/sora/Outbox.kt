package dev.soraai.sora

import android.app.job.JobInfo
import android.app.job.JobScheduler
import android.content.ComponentName
import android.content.Context

/**
 * Sends the messages that were written with no connection. One implementation, used by the screen,
 * by the app start and by the background job, so two of them can never send the same message twice:
 * an item leaves the outbox only after the server has taken it, and the loop stops at the first
 * failure so the order is kept.
 */
object Outbox {

    /** After this many failed attempts the item is shown as failing and waits for a person. */
    const val MAX_ATTEMPTS = 3

    private const val JOB_ID = 4211

    data class Outcome(val sent: Int, val waiting: Int, val failing: Int)

    /**
     * Asks the system to run the drain as soon as there is a network, even if the app is in the
     * background or was killed. Persisted, so it also survives a reboot.
     */
    fun schedule(context: Context) {
        val jobs = context.getSystemService(Context.JOB_SCHEDULER_SERVICE) as? JobScheduler ?: return
        try {
            val job = JobInfo.Builder(JOB_ID, ComponentName(context, OutboxJobService::class.java))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPersisted(true)
                .build()
            jobs.schedule(job)
        } catch (e: Exception) {
            // Scheduling can be refused (quota, or a device that blocks jobs): the app start and the
            // network callback still drain it while the app is open.
        }
    }

    /** Blocking. Call from a worker thread, never from the main one. */
    fun drain(prefs: Prefs, store: ChatStore, sourcesLabel: String): Outcome {
        var sent = 0
        while (true) {
            val next = store.queued().firstOrNull() ?: break
            // Given up on: it stays visible as failing until a person asks for another try.
            if (next.attempts >= MAX_ATTEMPTS) break
            val reply = try {
                Api.withSession(prefs) {
                    Api.send(
                        next.text,
                        next.history.map { ChatMsg(it.role, it.content, createdAt = it.createdAt) },
                        next.fastMode,
                        next.web,
                        modelMode = next.modelMode,
                        chatMode = next.chatMode,
                        attachments = emptyList()
                    )
                }
            } catch (e: Exception) {
                // One failure stops the queue: sending the next one first would answer out of order.
                store.noteAttempt(next.id, e.message ?: e.javaClass.simpleName)
                break
            }
            store.complete(next.id, next.chatId, withSources(reply, sourcesLabel))
            sent += 1
        }
        return Outcome(sent, store.queuedCount(), store.failingCount())
    }

    private fun withSources(reply: Api.ChatReply, label: String): String {
        if (reply.sources.isEmpty()) return reply.text
        val lines = reply.sources.map { "[${it.n}] ${it.title}\n${it.url}" }
        return reply.text + "\n\n**" + label + "**\n" + lines.joinToString("\n")
    }
}
