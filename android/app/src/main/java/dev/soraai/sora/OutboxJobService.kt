package dev.soraai.sora

import android.app.job.JobParameters
import android.app.job.JobService

/**
 * The drain the system runs for us when a network comes back, with the app in the background or gone.
 * It is the same Outbox.drain the screen uses; nothing here is special-cased.
 */
class OutboxJobService : JobService() {

    override fun onStartJob(params: JobParameters): Boolean {
        val prefs = Prefs(this)
        if (prefs.refreshToken.isEmpty()) return false
        val store = ChatStore(this)
        val label = getString(R.string.sources)
        Thread {
            var again = false
            try {
                val outcome = Outbox.drain(prefs, store, label)
                // Keep asking while something is still waiting and nothing has given up.
                again = outcome.waiting > 0 && outcome.failing == 0
            } catch (e: Exception) {
                again = true
            }
            jobFinished(params, again)
        }.start()
        return true
    }

    override fun onStopJob(params: JobParameters): Boolean = true
}
