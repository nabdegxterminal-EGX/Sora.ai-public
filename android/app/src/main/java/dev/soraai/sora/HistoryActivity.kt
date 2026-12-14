package dev.soraai.sora

import android.content.Intent
import android.os.Bundle
import android.view.View
import android.widget.ImageView
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.app.AppCompatDelegate
import androidx.core.os.LocaleListCompat
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import java.net.CookieHandler
import java.net.CookieManager
import java.net.CookiePolicy
import java.util.concurrent.Executors

class HistoryActivity : AppCompatActivity() {

    private val io = Executors.newSingleThreadExecutor()
    private lateinit var prefs: Prefs
    private lateinit var adapter: HistoryAdapter
    private lateinit var emptyView: TextView
    private lateinit var store: ChatStore

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = Prefs(this)
        store = ChatStore(this)
        setContentView(R.layout.activity_history)

        emptyView = findViewById(R.id.empty)
        adapter = HistoryAdapter(onOpen = { chat -> openChat(chat) }, onDelete = { chat -> confirmDelete(chat) })
        val list = findViewById<RecyclerView>(R.id.chats)
        list.layoutManager = LinearLayoutManager(this)
        list.adapter = adapter

        findViewById<ImageView>(R.id.btnBack).setOnClickListener { finish() }
        findViewById<TextView>(R.id.btnLang).setOnClickListener { toggleLanguage() }
        findViewById<TextView>(R.id.btnSignOut).setOnClickListener { signOut() }

        load()
    }

    private fun load() {
        if (prefs.refreshToken.isEmpty()) {
            goLogin()
            return
        }
        emptyView.text = getString(R.string.chats_loading)
        emptyView.visibility = View.VISIBLE
        emptyView.setOnClickListener { load() }
        io.execute {
            // The list this phone already knows, so the screen fills with no connection too.
            val cached = store.conversations()
            if (cached.isNotEmpty()) {
                runOnUiThread {
                    if (isFinishing) return@runOnUiThread
                    adapter.setAll(cached)
                    emptyView.visibility = View.GONE
                }
            }
            try {
                val chats = Api.withSession(prefs) { Api.chats() }
                store.rememberConversations(chats)
                runOnUiThread {
                    if (isFinishing) return@runOnUiThread
                    adapter.setAll(chats)
                    emptyView.text = getString(R.string.no_chats)
                    emptyView.visibility = if (chats.isEmpty()) View.VISIBLE else View.GONE
                }
            } catch (e: Exception) {
                val message = e.message ?: getString(R.string.error_generic)
                runOnUiThread {
                    if (isFinishing) return@runOnUiThread
                    if (message == Api.SIGN_IN_REQUIRED) {
                        goLogin()
                    } else if (cached.isEmpty()) {
                        emptyView.text = message + "\n" + getString(R.string.tap_to_retry)
                        emptyView.visibility = View.VISIBLE
                    } else {
                        // Cached conversations are on screen: say why they may be behind, keep them.
                        emptyView.text = getString(R.string.offline_banner)
                        emptyView.visibility = View.VISIBLE
                    }
                }
            }
        }
    }

    private fun openChat(chat: Api.ChatRef) {
        startActivity(
            Intent(this, MainActivity::class.java)
                .putExtra(MainActivity.EXTRA_CHAT_ID, chat.id)
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        )
        finish()
    }

    private fun confirmDelete(chat: Api.ChatRef) {
        AlertDialog.Builder(this)
            .setMessage(R.string.delete_chat)
            .setPositiveButton(R.string.delete) { _, _ -> deleteChat(chat) }
            .setNegativeButton(R.string.cancel, null)
            .show()
    }

    private fun deleteChat(chat: Api.ChatRef) {
        io.execute {
            try {
                Api.withSession(prefs) { Api.deleteChat(chat.id) }
                store.forgetConversation(chat.id)
                runOnUiThread {
                    adapter.remove(chat.id)
                    emptyView.visibility = if (adapter.itemCount == 0) View.VISIBLE else View.GONE
                }
            } catch (e: Exception) {
                // Kept on screen: the server did not delete it, so neither does this list.
                val message = e.message ?: getString(R.string.delete_failed)
                runOnUiThread { Toast.makeText(this, message, Toast.LENGTH_LONG).show() }
            }
        }
    }

    private fun toggleLanguage() {
        val current = AppCompatDelegate.getApplicationLocales().toLanguageTags()
        val next = if (current.startsWith("ar")) "en" else "ar"
        Prefs(this).appLanguage = next
        AppCompatDelegate.setApplicationLocales(LocaleListCompat.forLanguageTags(next))
    }

    private fun signOut() {
        // Nothing this phone kept for the account survives the sign-out.
        LocalData.wipe(this)
        prefs.clear()
        CookieHandler.setDefault(CookieManager(null, CookiePolicy.ACCEPT_ALL))
        goLogin()
    }

    private fun goLogin() {
        startActivity(
            Intent(this, LoginActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
        )
        finish()
    }
}
