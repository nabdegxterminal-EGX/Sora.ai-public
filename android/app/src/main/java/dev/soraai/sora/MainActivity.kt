package dev.soraai.sora

import android.Manifest
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.net.Uri
import android.provider.MediaStore
import android.speech.RecognitionListener
import android.speech.SpeechRecognizer
import android.util.Base64
import android.os.Bundle
import android.speech.RecognizerIntent
import android.speech.tts.TextToSpeech
import android.text.Editable
import android.text.TextWatcher
import android.view.Gravity
import android.view.View
import android.view.Window
import android.widget.LinearLayout
import android.view.ViewGroup
import android.widget.EditText
import android.widget.ImageView
import android.widget.PopupMenu
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.view.GravityCompat
import androidx.drawerlayout.widget.DrawerLayout
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.Calendar
import java.util.UUID
import java.util.Locale
import java.util.concurrent.Executors

class MainActivity : AppCompatActivity() {

    companion object {
        const val EXTRA_CHAT_ID = "extra_chat_id"
        const val EXTRA_NEW_CHAT = "extra_new_chat"
        /** A picture from Sora Studio to edit: base64, plus its mime type. */
        const val EXTRA_EDIT_IMAGE = "extra_edit_image"
        const val EXTRA_EDIT_MIME = "extra_edit_mime"
        private const val REQ_SPEECH = 4211
        private const val REQ_STORAGE = 4212
        private const val REQ_AUDIO = 4213
        private const val REQ_CAPTURE = 4214
        private const val REQ_GALLERY = 4215
        private const val REQ_FILE = 4216

        /** Mirrors IMAGE_STYLES in the website: id, label, prompt suffix. */
        private val IMAGE_STYLES = listOf(
            Triple("none", "No style", ""),
            Triple("anime", "Anime", ", anime style, cel shading, vibrant colors, clean lineart"),
            Triple("realistic", "Realistic", ", ultra realistic photograph, high detail, natural lighting, 50mm lens"),
            Triple("logo", "Logo", ", minimal flat vector logo design, centered on a solid background, no text, clean edges"),
            Triple("pixel", "Pixel Art", ", pixel art, 16-bit retro game style, limited palette"),
            Triple("3d", "3D Render", ", 3d render, octane render, soft studio lighting, high detail"),
            Triple("watercolor", "Watercolor", ", watercolor painting, soft color washes, paper texture")
        )
    }

    private val io = Executors.newCachedThreadPool()
    private var tts: TextToSpeech? = null
    private lateinit var prefs: Prefs
    private lateinit var adapter: ChatAdapter
    private lateinit var drawerAdapter: DrawerAdapter
    private lateinit var list: RecyclerView
    private lateinit var chatsList: RecyclerView
    private lateinit var drawer: DrawerLayout
    private lateinit var input: EditText
    private lateinit var search: EditText
    private lateinit var emptyView: View
    private lateinit var followUps: View

    private var chatId: String = ""
    private var sending = false
    /** What this phone already has, so the app opens on a conversation rather than a blank screen. */
    private lateinit var store: ChatStore
    private lateinit var offlineBanner: TextView
    private var queuedCount = 0
    private var failingCount = 0
    private var draining = false
    private var netCallback: ConnectivityManager.NetworkCallback? = null
    private var imageMode = false
    /** Set when a picture came in from Sora Studio to be edited: it goes out with the instruction. */
    private var editSourceData = ""
    private var editSourceMime = "image/jpeg"
    private var aspect = "1:1"
    private var styleId = "none"
    // Arabic text drawn on the picture by the worker, never by the image model: the four fields the
    // site's image panel sends. Empty text means a plain picture, exactly as before.
    private var arText = ""
    private var arPosition = "bottom"
    private var arSize = 0
    private var arColor = "#ffffff"
    private var allChats: List<Api.ChatRef> = emptyList()
    private var query: String = ""
    private var listening = false
    private var recognizer: SpeechRecognizer? = null
    private var dictationBase = ""
    private var pendingImage: Api.Attach? = null
    private var pendingChatMode: String? = null
    private var captureFile: File? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = Prefs(this)
        store = ChatStore(this)
        fastMode = prefs.fastMode
        webMode = false
        if (prefs.refreshToken.isEmpty()) {
            goLogin()
            return
        }
        setContentView(R.layout.activity_main)

        drawer = findViewById(R.id.drawer)
        list = findViewById(R.id.messages)
        input = findViewById(R.id.input)
        emptyView = findViewById(R.id.suggestions)
        followUps = findViewById(R.id.followUps)
        findViewById<View>(R.id.followUp1).setOnClickListener {
            sendSuggestion(getString(R.string.follow_up_explain))
        }
        findViewById<View>(R.id.followUp2).setOnClickListener {
            sendSuggestion(getString(R.string.follow_up_example))
        }
        search = findViewById(R.id.searchChats)
        chatsList = findViewById(R.id.chatsList)
        offlineBanner = findViewById(R.id.offlineBanner)
        offlineBanner.setOnClickListener { if (failingCount > 0) retryQueued() }

        adapter = ChatAdapter()
        adapter.onLongPress = { position, msg -> showMessageActions(position, msg) }
        adapter.onCopy = { msg -> copyToClipboard(msg.content) }
        adapter.onListen = { msg -> speak(msg.content) }
        adapter.onRegenerate = { regenerate() }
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
            onDelete = { ref -> confirmDelete(ref) },
            onMenu = { ref, pinned -> showChatSheet(ref, pinned) }
        )
        chatsList.layoutManager = LinearLayoutManager(this)
        chatsList.adapter = drawerAdapter

        findViewById<ImageView>(R.id.btnHistory).setOnClickListener {
            refreshChats()
            drawer.openDrawer(GravityCompat.START)
        }
        findViewById<View>(R.id.btnDrawerClose).setOnClickListener {
            drawer.closeDrawer(GravityCompat.START)
        }
        findViewById<View>(R.id.btnNew).setOnClickListener { startNewChat() }
        findViewById<View>(R.id.rowVault).setOnClickListener {
            drawer.closeDrawer(GravityCompat.START)
            showVaultDialog()
        }
        findViewById<View>(R.id.rowImages).setOnClickListener {
            drawer.closeDrawer(GravityCompat.START)
            startActivity(Intent(this, ImagesActivity::class.java))
        }
        findViewById<View>(R.id.rowTools).setOnClickListener {
            drawer.closeDrawer(GravityCompat.START)
            startActivity(Intent(this, ToolsActivity::class.java))
        }
        findViewById<View>(R.id.rowStudio).setOnClickListener {
            drawer.closeDrawer(GravityCompat.START)
            startActivity(Intent(this, StudioActivity::class.java))
        }
        findViewById<View>(R.id.btnDrawerSettings).setOnClickListener {
            drawer.closeDrawer(GravityCompat.START)
            startActivity(Intent(this, SettingsActivity::class.java))
        }
        findViewById<View>(R.id.btnDrawerNew).setOnClickListener {
            drawer.closeDrawer(GravityCompat.START)
            startNewChat()
        }
        findViewById<View>(R.id.btnClearAll).setOnClickListener { confirmClearAll() }
        findViewById<View>(R.id.btnChatsToggle).setOnClickListener {
            chatsOpen = !chatsOpen
            findViewById<ImageView>(R.id.chatsChevron).rotation = if (chatsOpen) 0f else -90f
            renderChats()
        }
        findViewById<View>(R.id.btnTalk).setOnClickListener {
            if (input.text.isNullOrBlank()) dictate(sendNow = true) else sendMessage()
        }
        findViewById<View>(R.id.btnFast).setOnClickListener { showModelSheet() }
        paintModel()
        paintWebToggle()
        findViewById<View>(R.id.btnWeb).setOnClickListener {
            webMode = !webMode
            prefs.webSearch = false
            paintWebToggle()
        }
        findViewById<ImageView>(R.id.btnPlus).setOnClickListener { showComposerMenu() }
        findViewById<View>(R.id.sug1).setOnClickListener {
            // One shot, exactly like the web: the next message is a picture request, not every message.
            if (!imageMode) toggleImageMode() else imageMode = false
            paintChips()
            input.requestFocus()
        }
        paintChips()
        input.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) = Unit
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) = Unit
            override fun afterTextChanged(s: Editable?) = paintTalk()
        })
        paintTalk()

        val displayName = prefs.email.substringBefore('@').ifEmpty { getString(R.string.profile) }
        val initial = displayName.firstOrNull()?.uppercase() ?: "S"
        findViewById<TextView>(R.id.profileEmail).text = displayName
        // The badge comes from the server's answer about this account, never from a local flag.
        val badge = findViewById<TextView>(R.id.roleBadge)
        Thread {
            val role = runCatching { Api.withSession(prefs) { Api.role() } }.getOrDefault("user")
            runOnUiThread {
                if (role == "owner" || role == "admin") {
                    badge.text = if (role == "owner") getString(R.string.role_owner) else getString(R.string.role_admin)
                    badge.visibility = android.view.View.VISIBLE
                } else {
                    badge.visibility = android.view.View.GONE
                }
            }
        }.start()
        findViewById<TextView>(R.id.avatar).text = initial
        findViewById<TextView>(R.id.avatarBottom).text = initial

        search.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) = Unit
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) = Unit
            override fun afterTextChanged(s: Editable?) {
                query = s?.toString().orEmpty()
                renderChats()
            }
        })

        refreshEmpty()

        // The drawer fills from what is already on the phone, then the network corrects it.
        io.execute {
            val cached = store.conversations()
            val waiting = store.queuedCount()
            runOnUiThread {
                if (cached.isNotEmpty() && allChats.isEmpty()) {
                    allChats = cached
                    renderChats()
                }
                queuedCount = waiting
                paintOffline()
            }
        }
        watchNetwork()
        // A queue from a previous run, or from before the app was killed, goes out as soon as it can.
        Outbox.schedule(this)
        drainOutbox()
        LocalData.ensureAccount(this, prefs.accountKey())
        ensureSession { openFromIntent(intent) }
    }

    /**
     * Watches the default network. The banner appears the moment there is none and clears itself when
     * it comes back, and the return also kicks whatever was waiting in the outbox.
     */
    private fun watchNetwork() {
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                runOnUiThread { paintOffline(); drainOutbox() }
            }
            override fun onLost(network: Network) {
                runOnUiThread { paintOffline() }
            }
            override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) {
                runOnUiThread {
                    paintOffline()
                    // onAvailable can arrive before the network is actually usable; this is the moment
                    // it becomes usable, so this is where the queue has to be kicked again.
                    if (isOnline()) drainOutbox()
                }
            }
        }
        netCallback = callback
        try {
            cm.registerDefaultNetworkCallback(callback)
        } catch (e: Exception) {
            // Without the callback the banner is painted on each screen change instead.
        }
    }

    /**
     * True when the phone has a network that claims internet access. It deliberately does not wait for
     * NET_CAPABILITY_VALIDATED: on his phone the queue was checked in the moment between the network
     * appearing and being validated, saw "offline", and stopped. A send that really fails now records
     * the failure instead.
     */
    private fun isOnline(): Boolean {
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return true
        val caps = cm.getNetworkCapabilities(cm.activeNetwork) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    /** One line above the conversation: why nothing is answering, and how much is waiting. */
    private fun paintOffline() {
        if (!::offlineBanner.isInitialized) return
        when {
            // Something gave up: say so, and make the line itself the retry.
            failingCount > 0 -> {
                offlineBanner.text = getString(R.string.offline_failing, failingCount)
                offlineBanner.visibility = View.VISIBLE
            }
            !isOnline() && queuedCount > 0 -> {
                offlineBanner.text = getString(R.string.offline_banner_queued, queuedCount)
                offlineBanner.visibility = View.VISIBLE
            }
            !isOnline() -> {
                offlineBanner.text = getString(R.string.offline_banner)
                offlineBanner.visibility = View.VISIBLE
            }
            queuedCount > 0 -> {
                offlineBanner.text = getString(R.string.offline_sending)
                offlineBanner.visibility = View.VISIBLE
            }
            else -> offlineBanner.visibility = View.GONE
        }
    }

    /** Keeps a message the network cannot take yet, and shows it as waiting rather than sent. */
    private fun queueOffline(text: String, useWeb: Boolean, history: List<ChatMsg>, alreadyShown: Boolean) {
        if (chatId.isEmpty()) chatId = UUID.randomUUID().toString()
        val id = chatId
        val chatMode = pendingChatMode
        pendingChatMode = null
        val item = ChatStore.Queued(
            id = UUID.randomUUID().toString(),
            chatId = id,
            text = text,
            createdAt = System.currentTimeMillis(),
            fastMode = fastMode,
            web = useWeb,
            modelMode = prefs.modelMode,
            chatMode = chatMode,
            history = history.filter { it.content.isNotBlank() }.map {
                ChatStore.StoredMessage(it.role, it.content, if (it.createdAt > 0) it.createdAt else System.currentTimeMillis())
            }
        )
        if (!alreadyShown) {
            adapter.add(ChatMsg("user", text, queued = true))
            refreshEmpty()
            scrollToEnd()
        }
        val view = adapter.snapshot().filter { !it.pending }
        // The system takes over from here: the drain runs when a network appears, even with the app
        // in the background or killed, and the screen does not have to stay on this chat.
        Outbox.schedule(this)
        io.execute {
            store.enqueue(item)
            store.rememberMessages(id, view)
            val waiting = store.queuedCount()
            runOnUiThread {
                queuedCount = waiting
                failingCount = store.failingCount()
                paintOffline()
            }
        }
    }

    /**
     * Runs the shared drain on a worker thread and paints what came of it. The actual sending is in
     * Outbox, so the background job and this screen cannot disagree.
     */
    private fun drainOutbox() {
        if (draining) return
        if (prefs.refreshToken.isEmpty()) return
        draining = true
        io.execute {
            val outcome = runCatching { Outbox.drain(prefs, store, getString(R.string.sources)) }
                .getOrDefault(Outbox.Outcome(0, store.queuedCount(), store.failingCount()))
            val view = if (chatId.isNotEmpty()) store.messages(chatId) else null
            runOnUiThread {
                draining = false
                queuedCount = outcome.waiting
                failingCount = outcome.failing
                if (outcome.sent > 0 && view != null) {
                    adapter.setAll(view)
                    refreshEmpty()
                    scrollToEnd()
                }
                paintOffline()
                if (outcome.sent > 0) persist()
            }
            if (outcome.waiting > 0) Outbox.schedule(this)
        }
    }

    /** A person asking for another try on messages that gave up. */
    private fun retryQueued() {
        io.execute {
            store.resetAttempts()
            val outcome = runCatching { Outbox.drain(prefs, store, getString(R.string.sources)) }
                .getOrDefault(Outbox.Outcome(0, store.queuedCount(), store.failingCount()))
            val view = if (chatId.isNotEmpty()) store.messages(chatId) else null
            runOnUiThread {
                queuedCount = outcome.waiting
                failingCount = outcome.failing
                if (view != null) {
                    adapter.setAll(view)
                    refreshEmpty()
                    scrollToEnd()
                }
                paintOffline()
                if (outcome.sent > 0) persist()
            }
            if (outcome.waiting > 0) Outbox.schedule(this)
        }
    }

    /** Messages still waiting in a conversation are appended to what the server returned. */
    private fun mergeQueued(chatId: String, messages: List<ChatMsg>): List<ChatMsg> {
        val waiting = store.queuedFor(chatId)
        if (waiting.isEmpty()) return messages
        return messages + waiting.map { ChatMsg("user", it.text, queued = true, createdAt = it.createdAt) }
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
                // Only the server saying "no" is a sign-out. A phone that cannot reach the server is
                // offline, not signed out, and the app carries on with what it has on the device.
                val refused = e is Api.ApiException && e.message == Api.SIGN_IN_REQUIRED
                runOnUiThread {
                    if (isFinishing) return@runOnUiThread
                    if (refused) goLogin() else then()
                }
            }
        }
    }

    private fun openFromIntent(intent: Intent?) {
        val edit = intent?.getStringExtra(EXTRA_EDIT_IMAGE).orEmpty()
        if (edit.isNotEmpty()) {
            intent?.removeExtra(EXTRA_EDIT_IMAGE)
            editSourceData = edit
            editSourceMime = intent?.getStringExtra(EXTRA_EDIT_MIME).orEmpty().ifBlank { "image/jpeg" }
            intent?.removeExtra(EXTRA_EDIT_MIME)
            // An edit is an image request from the first word: the mode is on and the field asks for the change.
            imageMode = true
            paintChips()
            input.hint = getString(R.string.edit_image_hint)
        }
        if (intent?.getBooleanExtra(EXTRA_NEW_CHAT, false) == true) {
            intent.removeExtra(EXTRA_NEW_CHAT)
            startNewChat()
            return
        }
        val id = intent?.getStringExtra(EXTRA_CHAT_ID).orEmpty()
        if (id.isEmpty()) return
        intent?.removeExtra(EXTRA_CHAT_ID)
        loadChat(id)
    }

    private fun loadChat(id: String) {
        io.execute {
            // What is on the phone goes up first: with no connection this is the whole screen.
            val cached = store.messages(id)
            if (cached.isNotEmpty()) {
                val shown = mergeQueued(id, cached)
                runOnUiThread {
                    chatId = id
                    adapter.setAll(shown)
                    refreshEmpty()
                    scrollToEnd()
                    paintOffline()
                }
            }
            if (!isOnline()) {
                if (cached.isEmpty()) runOnUiThread { toast(getString(R.string.offline_no_cached)) }
                return@execute
            }
            try {
                val messages = Api.withSession(prefs) { Api.loadChat(id) }
                prefs.rememberSnippet(id, messages.joinToString(" ") { it.content })
                store.rememberMessages(id, messages)
                val shown = mergeQueued(id, messages)
                runOnUiThread {
                    chatId = id
                    adapter.setAll(shown)
                    refreshEmpty()
                    scrollToEnd()
                }
            } catch (e: Exception) {
                if (cached.isEmpty()) runOnUiThread { toast(e.message ?: getString(R.string.error_generic)) }
            }
        }
    }

    /** Loads the chat list for the sidebar: pinned first, then grouped by date. */
    private fun refreshChats() {
        if (prefs.refreshToken.isEmpty()) return
        io.execute {
            val cached = store.conversations()
            if (cached.isNotEmpty()) {
                runOnUiThread {
                    allChats = cached
                    renderChats()
                }
            }
            try {
                val chats = Api.withSession(prefs) { Api.chats() }
                store.rememberConversations(chats)
                runOnUiThread {
                    allChats = chats
                    renderChats()
                }
            } catch (e: Exception) {
                // Keep whatever the drawer already shows, cached list included; the next open retries.
            }
        }
    }

    /** The chats section collapses from its header, the way the web drawer does. */
    private var chatsOpen = true

    private fun confirmClearAll() {
        AlertDialog.Builder(this)
            .setMessage(R.string.clear_all_confirm)
            .setNegativeButton(R.string.cancel, null)
            .setPositiveButton(R.string.clear_all) { _, _ ->
                val ids = allChats.map { it.id }
                io.execute {
                    ids.forEach { id -> runCatching { Api.withSession(prefs) { Api.deleteChat(id) } } }
                    store.forgetEverything()
                    runOnUiThread {
                        startNewChat()
                        refreshChats()
                        toast(getString(R.string.cleared_all))
                    }
                }
            }
            .show()
    }

    /** Code vault: every fenced block in this conversation, tap one to copy it. */
    private fun showVaultDialog() {
        val code = Regex("```[a-zA-Z0-9+#-]*\\n([\\s\\S]*?)```")
            .findAll(adapter.snapshot().joinToString("\n") { it.content })
            .map { it.groupValues[1].trim() }
            .filter { it.isNotEmpty() }
            .toList()
        if (code.isEmpty()) {
            AlertDialog.Builder(this)
                .setTitle(R.string.vault_title)
                .setMessage(R.string.vault_empty)
                .setPositiveButton(android.R.string.ok, null)
                .show()
            return
        }
        val labels = code.map { block -> block.lineSequence().first().take(60) }.toTypedArray()
        AlertDialog.Builder(this)
            .setTitle(R.string.vault_title)
            .setItems(labels) { _, which ->
                copyToClipboard(code[which])
                toast(getString(R.string.copied))
            }
            .show()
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
        if (chatsOpen) {
            rest.forEach { rows.add(DrawerRow.Chat(it, false)) }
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

    /** The three-dot on a chat row: pin or unpin, delete, or back out. */
    private fun showChatSheet(ref: Api.ChatRef, pinned: Boolean) {
        val labels = arrayOf(
            getString(R.string.rename),
            getString(if (pinned) R.string.unpin else R.string.pin),
            getString(R.string.delete),
            getString(R.string.cancel)
        )
        AlertDialog.Builder(this)
            .setTitle(R.string.chat_options)
            .setItems(labels) { _, which ->
                when (which) {
                    0 -> promptRename(ref)
                    1 -> {
                        prefs.togglePinned(ref.id)
                        renderChats()
                    }
                    2 -> confirmDelete(ref)
                }
            }
            .show()
    }

    /**
     * Renaming sends the title only. The server upserts the chat row and leaves the stored messages
     * alone when the list is empty, so a rename can never drop a conversation.
     */
    private fun promptRename(ref: Api.ChatRef) {
        val input = EditText(this).apply {
            setText(ref.title)
            setSelection(text.length)
            setSingleLine()
        }
        AlertDialog.Builder(this)
            .setTitle(R.string.rename)
            .setView(input)
            .setNegativeButton(R.string.cancel, null)
            .setPositiveButton(R.string.save) { _, _ ->
                val newTitle = input.text.toString().trim()
                if (newTitle.isNotEmpty() && newTitle != ref.title) {
                    io.execute {
                        runCatching { Api.withSession(prefs) { Api.saveChat(ref.id, newTitle, emptyList()) } }
                        runOnUiThread { refreshChats() }
                    }
                }
            }
            .show()
    }

    private fun confirmDelete(ref: Api.ChatRef) {
        AlertDialog.Builder(this)
            .setMessage(R.string.delete_chat)
            .setNegativeButton(R.string.cancel, null)
            .setPositiveButton(R.string.delete) { _, _ ->
                io.execute {
                    // Only a real answer from the server removes it here. A failure keeps the
                    // conversation and says so, instead of hiding something that still exists.
                    val result = runCatching { Api.withSession(prefs) { Api.deleteChat(ref.id) } }
                    if (result.isFailure) {
                        val message = result.exceptionOrNull()?.message ?: getString(R.string.delete_failed)
                        runOnUiThread { toast(message) }
                        return@execute
                    }
                    prefs.forgetChat(ref.id)
                    store.forgetConversation(ref.id)
                    runOnUiThread {
                        if (chatId == ref.id) startNewChat()
                        refreshChats()
                    }
                }
            }
            .show()
    }

    private fun toggleImageMode() {
        imageMode = !imageMode
        toast(if (imageMode) "Image mode on ($aspect)" else "Chat mode")
    }

    /** Fast (Groq) or Deep (Gemini), sent with every chat request. Remembered across restarts. */
    private var fastMode = true

    /** Live web search: the server fetches real pages and the answer comes back with its sources. */
    private var webMode = false

    private fun paintWebToggle() {
        findViewById<ImageView>(R.id.btnWeb).apply {
            setBackgroundResource(if (webMode) R.drawable.pill_fill else R.drawable.pill_outline)
            setColorFilter(getColor(if (webMode) R.color.talk_fg else R.color.muted))
            alpha = 1f
        }
    }

    /** The sources the server read, appended so the answer always shows where it came from. */
    private fun withSources(reply: Api.ChatReply): String {
        if (reply.sources.isEmpty()) return reply.text
        val lines = reply.sources.map { "[${it.n}] ${it.title}\n${it.url}" }
        return reply.text + "\n\n**" + getString(R.string.sources) + "**\n" + lines.joinToString("\n")
    }

    private fun sendSuggestion(prompt: String) {
        input.setText(prompt)
        input.setSelection(input.text.length)
        sendMessage()
    }

    private var sendAfterDictation = false

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    /**
     * The pill at the bottom-left of the composer. One control, two states: dictate when the field is
     * empty, send once there is something to send. Its size never changes, so typing cannot re-lay out
     * the row on every character.
     */
    private fun paintTalk() {
        val hasText = !input.text.isNullOrBlank()
        val label = findViewById<TextView>(R.id.talkLabel)
        val icon = findViewById<ImageView>(R.id.talkIcon)
        label.text = getString(
            when {
                listening -> R.string.listening
                hasText -> R.string.send
                else -> R.string.talk
            }
        )
        icon.setImageResource(if (hasText) R.drawable.ic_arrow_up else R.drawable.ic_wave)
        icon.imageTintList = android.content.res.ColorStateList.valueOf(getColor(R.color.talk_fg))
        label.setTextColor(getColor(R.color.talk_fg))
        findViewById<View>(R.id.btnTalk).background =
            resources.getDrawable(if (hasText) R.drawable.pill_send else R.drawable.pill_fill, theme)
    }

    private fun paintChips() {
        findViewById<View>(R.id.sug1).alpha = if (imageMode) 1f else 0.9f
        findViewById<View>(R.id.sug1).background =
            resources.getDrawable(if (imageMode) R.drawable.pill_fill else R.drawable.pill_subtle, theme)
    }

    private fun paintModel() {
        if (prefs.modelMode !in listOf("expert", "fast", "auto")) prefs.modelMode = "fast"
        findViewById<TextView>(R.id.fastLabel).text = getString(
            when (prefs.modelMode) {
                "build" -> R.string.mode_build
                "heavy" -> R.string.mode_heavy
                "expert" -> R.string.mode_expert
                "auto" -> R.string.mode_auto
                else -> R.string.mode_fast
            }
        )
    }

    private fun setMode(id: String) {
        prefs.modelMode = id
        fastMode = id == "fast" || id == "auto"
        prefs.fastMode = fastMode
        paintModel()
    }

    /** One row of a bottom sheet: icon, title, optional second line, and whether it is the chosen one. */
    private data class SheetRow(
        val icon: Int,
        val title: String,
        val sub: String?,
        val selected: Boolean,
        val available: Boolean,
        val onClick: () -> Unit
    )

    private fun showSheet(title: String?, rows: List<SheetRow>) {
        val dialog = android.app.Dialog(this)
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE)
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundResource(R.drawable.sheet_bg)
            setPadding(dp(10), dp(14), dp(10), dp(20))
        }
        if (title != null) {
            box.addView(TextView(this).apply {
                text = title
                textSize = 13f
                setTextColor(getColor(R.color.muted))
                setPadding(dp(14), dp(2), dp(14), dp(8))
            })
        }
        rows.forEach { row ->
            val line = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                setPadding(dp(14), dp(13), dp(14), dp(13))
                if (row.selected) setBackgroundResource(R.drawable.row_selected)
                alpha = if (row.available) 1f else 0.55f
                isClickable = true
                setOnClickListener {
                    dialog.dismiss()
                    row.onClick()
                }
            }
            line.addView(ImageView(this).apply {
                setImageResource(row.icon)
                setColorFilter(getColor(R.color.fg))
            }, LinearLayout.LayoutParams(dp(22), dp(22)))
            val texts = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                setPadding(dp(14), 0, dp(14), 0)
            }
            texts.addView(TextView(this).apply {
                text = row.title
                textSize = 15f
                setTextColor(getColor(R.color.fg))
            })
            if (row.sub != null) {
                texts.addView(TextView(this).apply {
                    text = row.sub
                    textSize = 12f
                    setTextColor(getColor(R.color.muted))
                    setPadding(0, dp(2), 0, 0)
                })
            }
            line.addView(texts, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
            if (row.selected) {
                line.addView(ImageView(this).apply {
                    setImageResource(R.drawable.ic_check)
                    setColorFilter(getColor(R.color.fg))
                }, LinearLayout.LayoutParams(dp(18), dp(18)))
            }
            box.addView(line)
        }
        dialog.setContentView(box)
        dialog.window?.apply {
            setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))
            setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
            setGravity(Gravity.BOTTOM)
        }
        dialog.show()
    }

    private fun showModelSheet() {
        val mode = prefs.modelMode
        showSheet(
            getString(R.string.mode_sheet_title),
            listOf(
                SheetRow(R.drawable.ic_star, getString(R.string.mode_expert), getString(R.string.mode_expert_sub), mode == "expert", true) { setMode("expert") },
                SheetRow(R.drawable.ic_bolt, getString(R.string.mode_fast), getString(R.string.mode_fast_sub), mode == "fast", true) { setMode("fast") },
                SheetRow(R.drawable.ic_refresh, getString(R.string.mode_auto), getString(R.string.mode_auto_sub), mode == "auto", true) { setMode("auto") }
            )
        )
    }

    private fun showComposerMenu() {
        showSheet(
            null,
            listOf(
                SheetRow(R.drawable.ic_camera, getString(R.string.sheet_camera), null, false, true) { capturePhoto() },
                SheetRow(R.drawable.ic_image, getString(R.string.sheet_gallery), null, false, true) { pickPhoto() },
                SheetRow(R.drawable.ic_file, getString(R.string.sheet_files), null, false, true) { pickFile() },
                SheetRow(R.drawable.ic_wand, getString(R.string.sheet_skills), null, false, true) { showSkills() },
                SheetRow(R.drawable.ic_link, getString(R.string.sheet_links), null, false, true) { askLink() }
            )
        )
    }

    private fun showSkills() {
        showSheet(
            getString(R.string.skills_title),
            listOf(
                SheetRow(R.drawable.ic_shield, getString(R.string.skill_review), null, false, true) {
                    pendingChatMode = "code-review"
                    toast(getString(R.string.skill_on))
                },
                SheetRow(R.drawable.ic_image, getString(R.string.skill_read_image), null, false, true) {
                    pendingChatMode = "image-read"
                    toast(getString(R.string.skill_on))
                },
                SheetRow(R.drawable.ic_hammer, getString(R.string.skill_build), null, false, true) {
                    setMode("build")
                    toast(getString(R.string.build_mode_on))
                }
            )
        )
    }

    private fun askLink() {
        val field = EditText(this).apply {
            hint = getString(R.string.link_prompt)
            setSingleLine(true)
        }
        AlertDialog.Builder(this)
            .setTitle(getString(R.string.sheet_links))
            .setView(field)
            .setPositiveButton(android.R.string.ok) { _, _ ->
                val url = field.text.toString().trim()
                if (url.isNotEmpty()) {
                    input.setText((input.text.toString() + " " + url).trim() + " ")
                    input.setSelection(input.text.length)
                }
            }
            .setNegativeButton(android.R.string.cancel, null)
            .show()
    }

    private fun capturePhoto() {
        val file = File(cacheDir, "sora-capture.jpg")
        captureFile = file
        val uri = FileProvider.getUriForFile(this, "$packageName.fileprovider", file)
        val intent = Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
            putExtra(MediaStore.EXTRA_OUTPUT, uri)
            addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
        }
        try {
            startActivityForResult(intent, REQ_CAPTURE)
        } catch (e: Exception) {
            toast(getString(R.string.attach_failed))
        }
    }

    private fun pickPhoto() {
        val intent = Intent(Intent.ACTION_PICK, MediaStore.Images.Media.EXTERNAL_CONTENT_URI)
        try {
            startActivityForResult(intent, REQ_GALLERY)
        } catch (e: Exception) {
            toast(getString(R.string.attach_failed))
        }
    }

    private fun pickFile() {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "*/*"
        }
        try {
            startActivityForResult(intent, REQ_FILE)
        } catch (e: Exception) {
            toast(getString(R.string.attach_failed))
        }
    }

    /** Downscales to something a vision model can read without sending a 12 megapixel file. */
    private fun attachBitmap(bitmap: Bitmap?) {
        if (bitmap == null) {
            toast(getString(R.string.attach_failed))
            return
        }
        val max = 1024
        val scale = minOf(1f, max.toFloat() / maxOf(bitmap.width, bitmap.height).toFloat())
        val scaled = if (scale < 1f) Bitmap.createScaledBitmap(bitmap, (bitmap.width * scale).toInt(), (bitmap.height * scale).toInt(), true) else bitmap
        val out = ByteArrayOutputStream()
        scaled.compress(Bitmap.CompressFormat.JPEG, 82, out)
        val data = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
        pendingImage = Api.Attach("photo.jpg", "image/jpeg", "image", dataUrl = "data:image/jpeg;base64,$data")
        input.hint = getString(R.string.sheet_camera)
        toast(getString(R.string.sheet_camera) + " ✓")
    }

    private fun readPickedFile(uri: Uri) {
        val name = queryDisplayName(uri) ?: uri.lastPathSegment?.substringAfterLast('/') ?: "file"
        val isPdf = name.endsWith(".pdf", true) ||
            contentResolver.getType(uri)?.equals("application/pdf", true) == true
        io.execute {
            // A PDF has no lines to read: its pages are pulled out here with the same reader the PDF
            // tab uses, and only that text is put in the message. A scan has none, and says so.
            if (isPdf) {
                val read = try {
                    contentResolver.openInputStream(uri)?.use { PdfText.read(this, it) }
                } catch (e: Exception) {
                    null
                }
                runOnUiThread {
                    val pages = read?.pages
                    if (read == null || pages == null || pages.length() == 0) {
                        toast(getString(R.string.attach_pdf_failed))
                        return@runOnUiThread
                    }
                    if (read.scanned) {
                        toast(getString(R.string.attach_pdf_scanned))
                        return@runOnUiThread
                    }
                    val body = StringBuilder()
                    for (i in 0 until pages.length()) {
                        val page = pages.optJSONObject(i) ?: continue
                        body.append("[page ").append(page.optInt("page", i + 1)).append("] ")
                            .append(page.optString("text")).append('\n')
                    }
                    input.setText("[$name]\n" + body.toString().take(20000) + "\n\n" + input.text.toString())
                    input.setSelection(input.text.length)
                }
                return@execute
            }
            val text = try {
                contentResolver.openInputStream(uri)?.bufferedReader()?.use { it.readText() }
            } catch (e: Exception) {
                null
            }
            runOnUiThread {
                if (text.isNullOrBlank()) {
                    toast(getString(R.string.attach_failed))
                } else {
                    input.setText("[$name]\n" + text + "\n\n" + input.text.toString())
                    input.setSelection(input.text.length)
                }
            }
        }
    }

    /** The name the file manager shows, which is what the message labels the attachment with. */
    private fun queryDisplayName(uri: Uri): String? {
        return try {
            contentResolver.query(uri, null, null, null, null)?.use { cursor ->
                val at = cursor.getColumnIndex(android.provider.OpenableColumns.DISPLAY_NAME)
                if (at >= 0 && cursor.moveToFirst()) cursor.getString(at) else null
            }
        } catch (e: Exception) {
            null
        }
    }

    private fun dictate(sendNow: Boolean) {
        sendAfterDictation = sendNow
        if (listening) {
            stopListening()
            return
        }
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), REQ_AUDIO)
            return
        }
        startListening()
    }

    private fun startListening() {
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            toast(getString(R.string.speech_unavailable))
            return
        }
        dictationBase = input.text.toString().let { if (it.isBlank() || it.endsWith(" ")) it else "$it " }
        recognizer?.destroy()
        recognizer = SpeechRecognizer.createSpeechRecognizer(this).apply {
            setRecognitionListener(object : RecognitionListener {
                override fun onReadyForSpeech(params: android.os.Bundle?) {
                    listening = true
                    paintTalk()
                }

                override fun onBeginningOfSpeech() = Unit
                override fun onRmsChanged(rmsdB: Float) = Unit
                override fun onBufferReceived(buffer: ByteArray?) = Unit
                override fun onEndOfSpeech() = Unit

                override fun onPartialResults(partialResults: android.os.Bundle?) {
                    val piece = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull().orEmpty()
                    if (piece.isNotBlank()) {
                        input.setText(dictationBase + piece)
                        input.setSelection(input.text.length)
                    }
                }

                override fun onResults(results: android.os.Bundle?) {
                    val said = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull().orEmpty()
                    listening = false
                    if (said.isNotBlank()) {
                        input.setText(dictationBase + said)
                        input.setSelection(input.text.length)
                    }
                    paintTalk()
                    if (sendAfterDictation && input.text.isNotBlank()) sendMessage()
                }

                override fun onError(error: Int) {
                    listening = false
                    paintTalk()
                    toast(getString(if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) R.string.speech_permission else R.string.speech_failed))
                }

                override fun onEvent(eventType: Int, params: android.os.Bundle?) = Unit
            })
        }
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, if (isArabicUi()) "ar-EG" else Locale.getDefault().toLanguageTag())
            putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, packageName)
        }
        listening = true
        paintTalk()
        recognizer?.startListening(intent)
    }

    private fun stopListening() {
        recognizer?.stopListening()
        listening = false
        paintTalk()
    }

    private fun isArabicUi(): Boolean =
        resources.configuration.locales.get(0)?.language?.startsWith("ar") == true

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == REQ_AUDIO) {
            if (grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) startListening()
            else toast(getString(R.string.speech_permission))
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (resultCode != RESULT_OK) return
        when (requestCode) {
            REQ_CAPTURE -> attachBitmap(captureFile?.let { BitmapFactory.decodeFile(it.absolutePath) })
            REQ_GALLERY -> {
                val uri = data?.data
                if (uri == null) toast(getString(R.string.attach_failed))
                else attachBitmap(
                    try {
                        contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it) }
                    } catch (e: Exception) {
                        null
                    }
                )
            }
            REQ_FILE -> data?.data?.let { readPickedFile(it) }
        }
    }

    private fun showImageOptions() {
        val ratios = arrayOf("1:1", "16:9", "9:16", "4:3", "3:4")
        val textLabel = getString(R.string.img_overlay_text) + if (arText.isBlank()) "" else " · " + arText.take(14)
        val overlay = listOf(
            textLabel,
            getString(R.string.img_overlay_pos, overlayPositionLabel()),
            getString(R.string.img_overlay_size, overlaySizeLabel()),
            getString(R.string.img_overlay_color, overlayColorLabel())
        )
        val labels = ratios.map { "Ratio $it" } + IMAGE_STYLES.map { "Style: ${it.second}" } + overlay
        AlertDialog.Builder(this)
            .setTitle("Image options")
            .setItems(labels.toTypedArray()) { _, which ->
                val stylesEnd = ratios.size + IMAGE_STYLES.size
                when {
                    which < ratios.size -> aspect = ratios[which]
                    which < stylesEnd -> styleId = IMAGE_STYLES[which - ratios.size].first
                    which == stylesEnd -> askOverlayText()
                    which == stylesEnd + 1 -> arPosition = when (arPosition) {
                        "bottom" -> "center"
                        "center" -> "top"
                        else -> "bottom"
                    }
                    which == stylesEnd + 2 -> arSize = when {
                        arSize == 0 -> 48
                        arSize == 48 -> 72
                        arSize == 72 -> 100
                        else -> 0
                    }
                    else -> arColor = when (arColor) {
                        "#ffffff" -> "#000000"
                        "#000000" -> "#d4af37"
                        "#d4af37" -> "#b91c1c"
                        else -> "#ffffff"
                    }
                }
                if (which >= stylesEnd) {
                    toast(if (arText.isBlank()) getString(R.string.img_overlay_text) else arText)
                } else {
                    toast("$aspect · ${IMAGE_STYLES.firstOrNull { it.first == styleId }?.second ?: ""}")
                }
            }
            .show()
    }

    /** One field, one line: the words he wants drawn on the picture, in Arabic. */
    private fun askOverlayText() {
        val field = android.widget.EditText(this).apply {
            setText(arText)
            hint = getString(R.string.img_overlay_hint)
            setSingleLine(true)
            setTextDirection(android.view.View.TEXT_DIRECTION_ANY_RTL)
            setPadding(32, 24, 32, 24)
        }
        AlertDialog.Builder(this)
            .setTitle(R.string.img_overlay_text)
            .setView(field)
            .setPositiveButton(android.R.string.ok) { _, _ -> arText = field.text.toString().trim().take(120) }
            .setNeutralButton(R.string.img_overlay_clear) { _, _ -> arText = "" }
            .setNegativeButton(android.R.string.cancel, null)
            .show()
    }

    private fun overlayPositionLabel(): String = when (arPosition) {
        "top" -> if (isArabicUi()) "فوق" else "top"
        "center" -> if (isArabicUi()) "النص" else "centre"
        else -> if (isArabicUi()) "تحت" else "bottom"
    }

    private fun overlaySizeLabel(): String = when (arSize) {
        48 -> "S"
        72 -> "M"
        100 -> "L"
        else -> "—"
    }

    private fun overlayColorLabel(): String = when (arColor) {
        "#000000" -> if (isArabicUi()) "أسود" else "black"
        "#d4af37" -> if (isArabicUi()) "ذهبي" else "gold"
        "#b91c1c" -> if (isArabicUi()) "أحمر" else "red"
        else -> if (isArabicUi()) "أبيض" else "white"
    }

    private fun sendImage(prompt: String, bubble: String = prompt) {
        if (sending) return
        // The mode is one-shot: it must not turn every later message into an image request.
        imageMode = false
        // So is the picture being edited: it belongs to this instruction, not to the next one.
        val usedSource = editSourceData.isNotEmpty()
        if (usedSource) {
            editSourceData = ""
            input.hint = getString(R.string.message_hint)
        }
        sending = true
        input.setText("")
        adapter.add(ChatMsg("user", bubble))
        adapter.add(ChatMsg("assistant", "", pending = true))
        refreshEmpty()
        scrollToEnd()
        val styled = prompt + (IMAGE_STYLES.firstOrNull { it.first == styleId }?.third ?: "")
        io.execute {
            try {
                val source = editSourceData
                val sourceMime = editSourceMime
                val generated = Api.withSession(prefs) {
                    Api.image(styled, aspect, "groq", arText, arPosition, arSize, arColor, source, sourceMime)
                }
                // One gallery for both clients: the site's pictures and the phone's are the same list.
                runCatching {
                    Api.withSession(prefs) {
                        Api.saveImage(generated.prompt.ifBlank { styled }, generated.mimeType, generated.data)
                    }
                }
                runOnUiThread {
                    // The expanded prompt rides under the picture as a copy-ready prompt card.
                    val card = if (generated.prompt.isBlank()) "" else "```prompt\n" + generated.prompt + "\n```"
                    adapter.replaceLast(ChatMsg("assistant", card, imageData = generated.data, imageMime = generated.mimeType))
                    showFollowUps(true)
                    keepImageInside(generated.data)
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

    private fun showMessageActions(position: Int, msg: ChatMsg) {
        val copy = getString(R.string.copy)
        val listen = getString(R.string.listen)
        val regenerate = getString(R.string.regenerate)
        val saveImage = getString(R.string.save_image)
        val shareImage = getString(R.string.share_image)
        val hasImage = msg.imageData.isNotEmpty()

        val options = ArrayList<String>()
        if (hasImage) {
            options.add(saveImage)
            options.add(shareImage)
        }
        options.add(copy)
        if (msg.role == "assistant") {
            options.add(listen)
            options.add(regenerate)
        }
        AlertDialog.Builder(this)
            .setItems(options.toTypedArray()) { _, which ->
                when (options[which]) {
                    saveImage -> downloadImageMessage(msg)
                    shareImage -> shareImageMessage(msg)
                    copy -> copyToClipboard(msg.content)
                    listen -> speak(msg.content)
                    regenerate -> regenerate()
                }
            }
            .show()
    }

    private fun imageBitmap(msg: ChatMsg): android.graphics.Bitmap? {
        if (msg.imageData.isEmpty()) return null
        return try {
            val bytes = android.util.Base64.decode(msg.imageData, android.util.Base64.DEFAULT)
            android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
        } catch (e: Exception) {
            null
        }
    }

    /** A generated image stays inside the app. Nothing reaches the phone's gallery until he asks. */
    private fun keepImageInside(data: String) {
        if (data.isBlank()) return
        io.execute {
            val file = Images.storeInside(this, prefs.accountKey(), data)
            if (file == null) {
                runOnUiThread { toast(getString(R.string.image_keep_failed)) }
            }
        }
    }

    private fun downloadImageMessage(msg: ChatMsg) {
        // Already in the gallery from the automatic save: say so instead of writing a second copy.
        // The entry is re-checked, because the user may have deleted the image from the gallery since.
        val knownKey = Images.keyOf(msg.imageData)
        val knownUri = Images.knownSave(knownKey)
        if (knownUri != null) {
            if (Images.stillThere(this, knownUri)) {
                toast(getString(R.string.image_already_saved))
                return
            }
            Images.forgetSave(knownKey)
        }
        val bitmap = imageBitmap(msg)
        if (bitmap == null) {
            toast(getString(R.string.image_save_failed))
            return
        }
        if (android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.Q &&
            checkSelfPermission(android.Manifest.permission.WRITE_EXTERNAL_STORAGE) !=
            android.content.pm.PackageManager.PERMISSION_GRANTED
        ) {
            // Android 9 and older need the storage permission before anything can reach the gallery.
            requestPermissions(arrayOf(android.Manifest.permission.WRITE_EXTERNAL_STORAGE), REQ_STORAGE)
            toast(getString(R.string.storage_permission_then_save))
            return
        }
        io.execute {
            val result = Images.saveToGallery(this, bitmap)
            runOnUiThread {
                if (result.uri != null && result.error == null) {
                    Images.rememberSave(Images.keyOf(msg.imageData), result.uri)
                    toast(getString(R.string.image_saved))
                } else {
                    // Say what actually went wrong instead of a generic failure.
                    toast(result.error ?: getString(R.string.image_save_failed))
                }
            }
        }
    }

    private fun shareImageMessage(msg: ChatMsg) {
        val bitmap = imageBitmap(msg) ?: return
        Images.share(this, bitmap)
    }

    private fun copyToClipboard(text: String) {
        val cm = getSystemService(ClipboardManager::class.java)
        cm.setPrimaryClip(ClipData.newPlainText("Sora", text))
        toast(getString(R.string.copied))
    }

    private fun speak(text: String) {
        val plain = Markdown.render(text).toString().replace(Regex("[*_`#>]"), " ").trim()
        if (plain.isEmpty()) return
        // Built on first use: binding a speech engine while the home screen is opening can stall it
        // on phones that have a slow or missing engine, and most sessions never read a reply aloud.
        val engine = tts ?: TextToSpeech(this) { status ->
            if (status == TextToSpeech.SUCCESS) {
                tts?.language = Locale.getDefault()
                tts?.speak(plain, TextToSpeech.QUEUE_FLUSH, null, "sora-reply")
            }
        }.also { tts = it }
        engine.stop()
        engine.speak(plain, TextToSpeech.QUEUE_FLUSH, null, "sora-reply")
    }

    /** Drop the last assistant reply and ask again from the same user message. */
    private fun regenerate() {
        if (sending) return
        val all = adapter.snapshot()
        val lastUser = all.indexOfLast { it.role == "user" }
        if (lastUser < 0) return
        val history = all.subList(0, lastUser).toList()
        val prompt = all[lastUser].content
        adapter.truncateTo(lastUser + 1)
        sending = true
        adapter.add(ChatMsg("assistant", "", pending = true))
        refreshEmpty()
        scrollToEnd()
        io.execute {
            try {
                val reply = Api.withSession(prefs) { Api.send(prompt, history, fastMode, webMode) }
                runOnUiThread {
                    adapter.replaceLast(ChatMsg("assistant", withSources(reply)))
                    sending = false
                    scrollToEnd()
                    persist()
                    showFollowUps(true)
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

    private fun sendMessage() {
        if (sending) return
        val text = input.text.toString().trim()
        if (text.isEmpty()) return
        // The mode switch forces a picture. Otherwise the shared server classifier decides, so the app
        // and the site agree, and the local rules stand in when the server cannot be reached.
        if (imageMode) {
            sendImage(text)
            return
        }
        // A "make" right after a picture prompt card runs that prompt. The server classifier only sees
        // the word, so without this the chat model answers "I cannot generate images".
        val lastReply = adapter.snapshot().lastOrNull { it.role == "assistant" && !it.pending }?.content
        val design = lastReply?.let { ImageIntent.designFrom(it) }
        if (ImageIntent.isMakeIt(text) && design != null) {
            sendImage(design, text)
            return
        }
        sending = true
        input.setText("")
        // Search is one send only: it must not stay on behind the user's back.
        val searched = webMode
        webMode = false
        paintWebToggle()
        io.execute {
            val verdict = runCatching { Api.withSession(prefs) { Api.classifyIntent(text) } }.getOrNull()
            val intent = verdict?.first ?: if (ImageIntent.looksLike(text)) "image" else "chat"
            val prompt = verdict?.second?.takeIf { it.isNotBlank() } ?: text
            runOnUiThread {
                if (isFinishing) return@runOnUiThread
                sending = false
                if (intent == "image") {
                    // "make it image not code" and "yea make it" name no subject of their own: what they
                    // point at is the design described in the turn before, plus whatever he added to it.
                    val added = ImageIntent.visualPart(text)
                    val resolved = when {
                        ImageIntent.needsReferent(text) && design != null ->
                            listOf(design, added).filter { it.isNotBlank() }.joinToString(", ")
                        prompt.isNotBlank() && prompt != text -> prompt
                        design != null -> listOf(design, added).filter { it.isNotBlank() }.joinToString(", ")
                        else -> ""
                    }
                    if (resolved.isNotBlank()) sendImage(resolved, text) else sendChat(text, searched)
                } else sendChat(text, searched)
            }
        }
    }

    private fun sendChat(text: String, useWeb: Boolean = false) {
        if (sending) return

        val attach = pendingImage
        if (!isOnline()) {
            // A picture cannot wait in the outbox: it is megabytes, and the server has to take it whole.
            if (attach != null) {
                toast(getString(R.string.offline_attachment))
                return
            }
            queueOffline(text, useWeb, adapter.snapshot(), alreadyShown = false)
            return
        }
        sending = true
        pendingImage = null
        input.hint = getString(R.string.message_hint)
        val chatMode = pendingChatMode
        pendingChatMode = null
        val history = adapter.snapshot()
        adapter.add(
            ChatMsg(
                "user",
                text,
                imageData = attach?.dataUrl?.substringAfter("base64,").orEmpty(),
                imageMime = attach?.mimeType.orEmpty()
            )
        )
        adapter.add(ChatMsg("assistant", "", pending = true))
        showFollowUps(false)
        refreshEmpty()
        scrollToEnd()

        io.execute {
            try {
                val reply = Api.withSession(prefs) {
                    Api.send(
                        text,
                        history,
                        fastMode,
                        useWeb,
                        modelMode = prefs.modelMode,
                        chatMode = chatMode,
                        attachments = listOfNotNull(attach)
                    )
                }
                runOnUiThread {
                    adapter.replaceLast(ChatMsg("assistant", withSources(reply)))
                    sending = false
                    scrollToEnd()
                    persist()
                    showFollowUps(true)
                }
            } catch (e: Exception) {
                val message = e.message ?: ""
                val wentOffline = !isOnline()
                runOnUiThread {
                    sending = false
                    if (message == Api.SIGN_IN_REQUIRED) {
                        adapter.removeLast()
                        goLogin()
                        return@runOnUiThread
                    }
                    if (wentOffline && attach == null) {
                        // The connection dropped mid-send: keep the message rather than losing it.
                        adapter.truncateTo((adapter.snapshot().size - 2).coerceAtLeast(0))
                        queueOffline(text, useWeb, history, alreadyShown = false)
                        return@runOnUiThread
                    }
                    adapter.removeLast()
                    toast(message.ifBlank { getString(R.string.error_generic) })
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
        val stamps = messages.map { it.createdAt }.filter { it > 0 }
        val startedAt = stamps.minOrNull() ?: System.currentTimeMillis()
        val lastAt = stamps.maxOrNull() ?: System.currentTimeMillis()
        io.execute {
            store.rememberMessages(id, messages)
            store.rememberConversations(listOf(Api.ChatRef(id, title, lastAt)))
            val saved = runCatching { Api.withSession(prefs) { Api.saveChat(id, title, messages, startedAt, lastAt) } }
            if (saved.isSuccess) {
                runOnUiThread { refreshChats() }
            }
        }
    }

    private fun startNewChat() {
        showFollowUps(false)
        chatId = ""
        adapter.setAll(emptyList())
        // A new chat starts clean: no search mode, no half-finished attachment, no image mode.
        webMode = false
        paintWebToggle()
        pendingImage = null
        pendingChatMode = null
        imageMode = false
        input.hint = getString(R.string.message_hint)
        input.setText("")
        paintChips()
        refreshEmpty()
        input.requestFocus()
    }

    private fun refreshEmpty() {
        emptyView.visibility = if (adapter.itemCount == 0) View.VISIBLE else View.GONE
    }

    /** Two muted follow-up lines under the last answer, the way the web build shows them. */
    private fun showFollowUps(visible: Boolean) {
        followUps.visibility = if (visible && adapter.itemCount > 0) View.VISIBLE else View.GONE
    }

    private fun scrollToEnd() {
        list.post {
            if (adapter.itemCount > 0) list.scrollToPosition(adapter.itemCount - 1)
        }
    }

    override fun onDestroy() {
        netCallback?.let { callback ->
            try {
                (getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager)?.unregisterNetworkCallback(callback)
            } catch (e: Exception) {
                // Already gone, or never registered.
            }
        }
        netCallback = null
        tts?.stop()
        tts?.shutdown()
        tts = null
        super.onDestroy()
    }

    private fun toast(message: String) {
        Toast.makeText(this, message, Toast.LENGTH_LONG).show()
    }

    /**
     * Asks for sign-in in context. A guest keeps the conversation they already have: this opens the
     * sign-in screen without clearing the app, and says why in plain words first.
     */
    private fun goLogin() {
        if (prefs.refreshToken.isEmpty()) {
            toast(getString(R.string.sign_in_to_continue))
        }
        startActivity(
            Intent(this, LoginActivity::class.java)
                .putExtra(LoginActivity.EXTRA_SHOW_FORM, true)
        )
    }
}
