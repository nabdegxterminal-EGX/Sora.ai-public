package dev.soraai.sora

import android.content.Context
import java.io.File

/**
 * Everything this phone keeps for one account, and the one place that clears it. Signing out must
 * leave nothing behind, and a second account on the same phone must never open the first one's work.
 */
object LocalData {

    private const val STAMP = "account"

    /** Deletes the cached conversations, the images and the files this app made for the account. */
    fun wipe(context: Context) {
        runCatching { File(context.filesDir, "chat-store.json").delete() }
        runCatching { File(context.filesDir, "chat-store.json.tmp").delete() }
        runCatching { File(context.filesDir, "images").deleteRecursively() }
        runCatching { File(context.cacheDir, "shared").deleteRecursively() }
        runCatching { File(context.cacheDir, "sora-capture.jpg").delete() }
        runCatching { stampFile(context).delete() }
    }

    /**
     * Called when the app opens: if the phone holds another account's data, it goes before anything
     * of theirs can be shown. The images already live in one folder per account; this covers the
     * cached conversations and anything left from a session that was never signed out.
     */
    fun ensureAccount(context: Context, account: String) {
        val stamp = stampFile(context)
        val previous = runCatching { if (stamp.exists()) stamp.readText().trim() else "" }.getOrDefault("")
        if (previous.isNotEmpty() && previous != account) wipe(context)
        runCatching { stamp.writeText(account) }
    }

    private fun stampFile(context: Context) = File(context.filesDir, STAMP)
}
