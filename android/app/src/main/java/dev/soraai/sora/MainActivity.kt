package dev.soraai.sora

import android.content.Intent
import android.os.Bundle
import android.text.Editable
import android.text.TextWatcher
import android.view.View
import android.widget.EditText
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.GravityCompat
import androidx.drawerlayout.widget.DrawerLayout
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import java.util.Calendar
import java.util.UUID
import java.util.concurrent.Executors

class MainActivity : AppCompatActivity() {

    companion object {
        const val EXTRA_CHAT_ID = "extra_chat_id"
    }

    private val io = Executors.newCachedThreadPool()
    private lateinit var prefs: Prefs
    private lateinit var adapter: ChatAdapter
    private lateinit var drawerAdapter: DrawerAdapter
    private lateinit var list: RecyclerView
    private lateinit var chatsList: RecyclerView
    private lateinit var drawer: DrawerLayout
    private lateinit var input: EditText
    private lateinit var search: EditText
    private lateinit var emptyView: TextView

    private var chatId: String = ""
    private var sending = false
    private var allChats: List<Api.ChatRef> = emptyList()
    private var query: String = ""

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = Prefs(this)
        if (prefs.refreshToken.isEmpty()) {
            goLogin()
            return
        }
        setContentView(R.layout.activity_main)

        drawer = findViewById(R.id.drawer)
        list = findViewById(R.id.messages)
        input = findViewById(R.id.input)
        emptyView = findViewById(R.id.empty)
        search = findViewById(R.id.searchChats)
        chatsList = findViewById(R.id.chatsList)

        adapter = ChatAdapter()
        list.layoutManager = LinearLayoutManager(this).apply { stackFromEnd = true }
        list.adapter = adapter

        drawerAdapter = DrawerAdapter(
            onOpen = { ref ->
                drawer.closeDrawer(GravityCompat.START)
                loadChat(ref.id)
            },
            onTogglePin = { ref ->
                prefs.togglePinned(ref.id)
                renderChats()
            },
            onDelete = { ref -> confirmDelete(ref) }
        )
        chatsList.layoutManager = LinearLayoutManager(this)
        chatsList.adapter = drawerAdapter

        findViewById<TextView>(R.id.btnSend).setOnClickListener { sendMessage() }
        findViewById<TextView>(R.id.btnHistory).setOnClickListener {
            refreshChats()
            drawer.openDrawer(GravityCompat.START)
        }
        findViewById<TextView>(R.id.btnNew).setOnClickListener { startNewChat() }
        findViewById<TextView>(R.id.btnSignOut).setOnClickListener { confirmSignOut() }

        findViewById<TextView>(R.id.profileEmail).text =
            prefs.email.ifEmpty { getString(R.string.profile) }
        findViewById<TextView>(R.id.avatar).text =
            prefs.email.firstOrNull()?.uppercase() ?: "S"

        search.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) = Unit
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) = Unit
            override fun afterTextChanged(s: Editable?) {
                query = s?.toString().orEmpty()
                renderChats()
            }
        })

        refreshEmpty()
        ensureSession { openFromIntent(intent) }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        openFromIntent(intent)
    }

    override fun onBackPressed() {
        if (::drawer.isInitialized && drawer.isDrawerOpen(GravityCompat.START)) {
            drawer.closeDrawer(GravityCompat.START)
            return
        }
        super.onBackPressed()
    }

    private fun ensureSession(then: () -> Unit) {
        if (prefs.refreshToken.isEmpty()) {
            goLogin()
            return
        }
        io.execute {
            try {
                Api.ensureSession(prefs)
                runOnUiThread { if (!isFinishing) then() }
            } catch (e: Exception) {
                val message = e.message ?: getString(R.string.error_generic)
                runOnUiThread {
                    if (isFinishing) return@runOnUiThread
                    if (message == Api.SIGN_IN_REQUIRED) goLogin() else toast(message)
                }
            }
        }
    }

    private fun openFromIntent(intent: Intent?) {
        val id = intent?.getStringExtra(EXTRA_CHAT_ID).orEmpty()
        if (id.isEmpty()) return
        intent?.removeExtra(EXTRA_CHAT_ID)
        loadChat(id)
    }

    private fun loadChat(id: String) {
        io.execute {
            try {
                val messages = Api.withSession(prefs) { Api.loadChat(id) }
                prefs.rememberSnippet(id, messages.joinToString(" ") { it.content })
                runOnUiThread {
                    chatId = id
                    adapter.setAll(messages)
                    refreshEmpty()
                    scrollToEnd()
                }
            } catch (e: Exception) {
                runOnUiThread { toast(e.message ?: getString(R.string.error_generic)) }
            }
        }
    }

    /** Loads the chat list for the sidebar: pinned first, then grouped by date. */
    private fun refreshChats() {
        if (prefs.refreshToken.isEmpty()) return
        io.execute {
            try {
                val chats = Api.withSession(prefs) { Api.chats() }
                runOnUiThread {
                    allChats = chats
                    renderChats()
                }
            } catch (e: Exception) {
                // Keep whatever the drawer already shows; the next open retries.
            }
        }
    }

    private fun renderChats() {
        val q = query.trim().lowercase()
        val visible = if (q.isEmpty()) {
            allChats
        } else {
            allChats.filter { ref ->
                ref.title.lowercase().contains(q) || prefs.snippetFor(ref.id).lowercase().contains(q)
            }
        }
        val pinnedIds = prefs.pinnedChats
        val rows = ArrayList<DrawerRow>()
        val pinned = visible.filter { pinnedIds.contains(it.id) }
        val rest = visible.filterNot { pinnedIds.contains(it.id) }

        if (pinned.isNotEmpty()) {
            rows.add(DrawerRow.Header(getString(R.string.pinned)))
            pinned.forEach { rows.add(DrawerRow.Chat(it, true)) }
        }
        if (rest.isNotEmpty()) {
            rows.add(DrawerRow.Header(getString(R.string.recent)))
            val groups = LinkedHashMap<String, MutableList<Api.ChatRef>>()
            rest.forEach { ref ->
                val label = bucketFor(ref.updatedAt)
                groups.getOrPut(label) { ArrayList() }.add(ref)
            }
            groups.forEach { (label, items) ->
                rows.add(DrawerRow.Header(label, sub = true))
                items.forEach { rows.add(DrawerRow.Chat(it, false)) }
            }
        }
        drawerAdapter.setAll(rows)
    }

    private fun bucketFor(updatedAt: Long): String {
        if (updatedAt <= 0L) return getString(R.string.older)
        val days = daysAgo(updatedAt)
        return when {
            days <= 0 -> getString(R.string.today)
            days == 1 -> getString(R.string.yesterday)
            days < 7 -> getString(R.string.last_7_days)
            else -> getString(R.string.older)
        }
    }

    private fun daysAgo(updatedAt: Long): Int {
        val then = Calendar.getInstance().apply {
            timeInMillis = updatedAt * 1000L
            set(Calendar.HOUR_OF_DAY, 0)
            set(Calendar.MINUTE, 0)
            set(Calendar.SECOND, 0)
            set(Calendar.MILLISECOND, 0)
        }.timeInMillis
        val now = Calendar.getInstance().apply {
            set(Calendar.HOUR_OF_DAY, 0)
            set(Calendar.MINUTE, 0)
            set(Calendar.SECOND, 0)
            set(Calendar.MILLISECOND, 0)
        }.timeInMillis
        return ((now - then) / 86_400_000L).toInt()
    }

    private fun confirmDelete(ref: Api.ChatRef) {
        AlertDialog.Builder(this)
            .setMessage(R.string.delete_chat)
            .setNegativeButton(R.string.cancel, null)
            .setPositiveButton(R.string.delete) { _, _ ->
                io.execute {
                    runCatching { Api.withSession(prefs) { Api.deleteChat(ref.id) } }
                    prefs.forgetChat(ref.id)
                    runOnUiThread {
                        if (chatId == ref.id) startNewChat()
                        refreshChats()
                    }
                }
            }
            .show()
    }

    private fun confirmSignOut() {
        AlertDialog.Builder(this)
            .setMessage(R.string.sign_out)
            .setNegativeButton(R.string.cancel, null)
            .setPositiveButton(R.string.sign_out) { _, _ ->
                prefs.clear()
                goLogin()
            }
            .show()
    }

    private fun sendMessage() {
        if (sending) return
        val text = input.text.toString().trim()
        if (text.isEmpty()) return
        sending = true
        input.setText("")

        val history = adapter.snapshot()
        adapter.add(ChatMsg("user", text))
        adapter.add(ChatMsg("assistant", "", pending = true))
        refreshEmpty()
        scrollToEnd()

        io.execute {
            try {
                val reply = Api.withSession(prefs) { Api.send(text, history) }
                runOnUiThread {
                    adapter.replaceLast(ChatMsg("assistant", reply))
                    sending = false
                    scrollToEnd()
                    persist()
                }
            } catch (e: Exception) {
                runOnUiThread {
                    adapter.removeLast()
                    sending = false
                    val message = e.message ?: getString(R.string.error_generic)
                    if (message == Api.SIGN_IN_REQUIRED) goLogin() else toast(message)
                }
            }
        }
    }

    private fun persist() {
        val messages = adapter.snapshot().filter { !it.pending && it.content.isNotBlank() }
        if (messages.isEmpty()) return
        if (chatId.isEmpty()) chatId = UUID.randomUUID().toString()
        val firstUser = messages.firstOrNull { it.role == "user" }?.content.orEmpty()
        val firstReply = messages.firstOrNull { it.role == "assistant" }?.content
        val title = Titles.make(firstUser, firstReply)
        val id = chatId
        prefs.rememberSnippet(id, messages.joinToString(" ") { it.content })
        io.execute {
            val saved = runCatching { Api.withSession(prefs) { Api.saveChat(id, title, messages) } }
            if (saved.isSuccess) {
                runOnUiThread { refreshChats() }
            }
        }
    }

    private fun startNewChat() {
        chatId = ""
        adapter.setAll(emptyList())
        refreshEmpty()
        input.requestFocus()
    }

    private fun refreshEmpty() {
        emptyView.visibility = if (adapter.itemCount == 0) View.VISIBLE else View.GONE
    }

    private fun scrollToEnd() {
        list.post {
            if (adapter.itemCount > 0) list.scrollToPosition(adapter.itemCount - 1)
        }
    }

    private fun toast(message: String) {
        Toast.makeText(this, message, Toast.LENGTH_LONG).show()
    }

    private fun goLogin() {
        startActivity(
            Intent(this, LoginActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
        )
        finish()
    }
}
