package dev.soraai.sora

import android.Manifest
import android.app.AlertDialog
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.media.MediaPlayer
import android.media.MediaRecorder
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import android.widget.VideoView
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.FileProvider
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.Executors

/**
 * Sora Studio: the pictures this account has made, newest first, and one tab for video.
 *
 * The list comes from the account's gallery on the server, the same one the site shows, so a picture
 * made on the phone appears on the web and the other way round. The video tab makes a short clip
 * from a prompt, waits for the render with a Cancel that stops the waiting, then plays it with a
 * Download. The voice tab hears a line read out and turns a recording into text.
 */
class ImagesActivity : AppCompatActivity() {

    private val io = Executors.newSingleThreadExecutor()
    private lateinit var prefs: Prefs
    private lateinit var grid: LinearLayout
    private var tab = "images"
    private val tabs = ArrayList<Pair<String, TextView>>()

    private var items: List<Api.ImageRef> = emptyList()
    private var videos: List<Api.VideoRef> = emptyList()
    private var loading = true
    private var failure = ""

    // The voice tab keeps its own state: the line in the box, the last audio file, and a recording.
    private var voicePanel: LinearLayout? = null
    private var voiceText: EditText? = null
    private var voiceStatus: TextView? = null
    private var transcript: TextView? = null
    private var playButton: TextView? = null
    private var shareButton: TextView? = null
    private var copyButton: TextView? = null
    private var recordButton: TextView? = null
    private var player: MediaPlayer? = null
    private var recorder: MediaRecorder? = null
    private var recordingFile: File? = null
    private var lastAudio: File? = null

    // A render in flight: its project id, the brief it was asked with, and when the wait started.
    private var generating: String? = null
    private var genPrompt = ""
    private var genStarted = 0L
    private var cancelled = false
    private val handler = Handler(Looper.getMainLooper())

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = Prefs(this)

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(getColor(R.color.bg))
        }

        // Header: back arrow, title centred, matching spacer so the title sits dead centre.
        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(8), dp(8), dp(8), dp(8))
        }
        bar.addView(ImageView(this).apply {
            setImageResource(R.drawable.ic_arrow_back)
            setColorFilter(getColor(R.color.fg))
            contentDescription = getString(R.string.back)
            scaleType = ImageView.ScaleType.CENTER
            setPadding(dp(10), dp(10), dp(10), dp(10))
            setOnClickListener { finish() }
        }, LinearLayout.LayoutParams(dp(44), dp(44)))
        bar.addView(TextView(this).apply {
            text = getString(R.string.studio_title)
            textSize = 17f
            gravity = Gravity.CENTER
            setTextColor(getColor(R.color.fg))
        }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        bar.addView(View(this), LinearLayout.LayoutParams(dp(44), dp(1)))
        root.addView(bar)

        val tabRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
            setPadding(dp(8), 0, dp(8), dp(10))
        }
        listOf(
            "images" to R.string.studio_tab_images,
            "video" to R.string.studio_tab_video,
            "voice" to R.string.studio_tab_voice,
            "pdf" to R.string.studio_tab_pdf
        )
            .forEach { (id, label) ->
                val pill = TextView(this).apply {
                    text = getString(label)
                    textSize = 13f
                    gravity = Gravity.CENTER
                    setPadding(dp(20), dp(10), dp(20), dp(10))
                    setOnClickListener { tab = id; paintTabs(); render() }
                }
                tabs.add(id to pill)
                tabRow.addView(pill, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
            }
        root.addView(tabRow)

        grid = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(10), 0, dp(10), dp(16))
        }
        val body = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        body.addView(grid)
        body.addView(buildVoicePanel())
        body.addView(buildPdfPanel())
        root.addView(
            ScrollView(this).apply { addView(body) },
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f)
        )

        setContentView(root)
        paintTabs()
        reload()
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    private var pdfPanel: PdfStudioPanel? = null

    // The picker is registered once, before the screen starts, the way Android requires.
    private val pickPdf = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) pdfPanel?.open(uri)
    }

    private fun buildPdfPanel(): View {
        val panel = PdfStudioPanel(this, prefs) { pickPdf.launch(arrayOf("application/pdf")) }
        pdfPanel = panel
        panel.view().visibility = View.GONE
        return panel.view()
    }

    private fun paintTabs() {
        tabs.forEach { (id, view) ->
            val selected = id == tab
            view.setBackgroundResource(if (selected) R.drawable.pill_grey else 0)
            view.setTextColor(getColor(if (selected) R.color.fg else R.color.muted))
        }
    }

    private fun reload() {
        loading = true
        failure = ""
        render()
        io.execute {
            val pictures = runCatching { Api.withSession(prefs) { Api.images() } }
            // A history that cannot be read leaves the clips alone instead of emptying the tab.
            val clips = runCatching { Api.withSession(prefs) { Api.videos() } }
            runOnUiThread {
                if (isFinishing) return@runOnUiThread
                loading = false
                pictures.onSuccess { items = it }
                pictures.onFailure { failure = it.message ?: getString(R.string.error_generic) }
                clips.onSuccess { videos = it }
                render()
            }
        }
    }

    private fun render() {
        grid.removeAllViews()
        voicePanel?.visibility = if (tab == "voice") View.VISIBLE else View.GONE
        pdfPanel?.view()?.visibility = if (tab == "pdf") View.VISIBLE else View.GONE
        grid.visibility = if (tab == "voice" || tab == "pdf") View.GONE else View.VISIBLE
        if (tab == "voice") return
        if (tab == "pdf") {
            pdfPanel?.refresh()
            return
        }
        if (tab == "video") {
            renderVideo()
            return
        }
        if (loading) {
            grid.addView(centredNote(getString(R.string.studio_loading), ""))
            return
        }
        if (failure.isNotBlank()) {
            val note = centredNote(failure, getString(R.string.studio_retry))
            note.setOnClickListener { reload() }
            grid.addView(note)
            return
        }
        if (items.isEmpty()) {
            grid.addView(centredNote(getString(R.string.studio_empty_title), getString(R.string.studio_empty_body)))
            return
        }
        // Two per row, newest first, the way the site lays them out.
        var row: LinearLayout? = null
        items.forEachIndexed { i, ref ->
            if (i % 2 == 0) {
                row = LinearLayout(this).apply {
                    orientation = LinearLayout.HORIZONTAL
                    setPadding(0, dp(5), 0, dp(5))
                    grid.addView(this)
                }
            }
            val tile = FrameLayout(this).apply {
                setBackgroundResource(R.drawable.tile_bg)
                clipToOutline = true
            }
            val picture = ImageView(this).apply {
                scaleType = ImageView.ScaleType.CENTER_CROP
                setBackgroundColor(getColor(R.color.muted))
                setOnClickListener { openPicture(ref) }
            }
            tile.addView(picture, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
            row?.addView(tile, LinearLayout.LayoutParams(0, dp(170), 1f).apply {
                marginStart = dp(4); marginEnd = dp(4)
            })
            loadThumbnail(ref, picture)
        }
        if (items.size % 2 == 1) {
            row?.addView(View(this), LinearLayout.LayoutParams(0, dp(1), 1f).apply {
                marginStart = dp(4); marginEnd = dp(4)
            })
        }
    }

    private fun centredNote(title: String, body: String): LinearLayout =
        LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(dp(20), dp(56), dp(20), dp(20))
            addView(TextView(this@ImagesActivity).apply {
                text = title
                textSize = 14f
                gravity = Gravity.CENTER
                setTextColor(getColor(R.color.fg))
            })
            if (body.isNotBlank()) addView(TextView(this@ImagesActivity).apply {
                text = body
                textSize = 12.5f
                gravity = Gravity.CENTER
                setTextColor(getColor(R.color.muted))
                setPadding(0, dp(8), 0, 0)
            })
        }

    /** Decoded small: a grid of full-size pictures would be a lot of memory for nothing. */
    private fun loadThumbnail(ref: Api.ImageRef, into: ImageView) {
        io.execute {
            val bitmap = runCatching {
                val bytes = Api.withSession(prefs) { Api.imageBytes(ref.id) } ?: return@runCatching null
                val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
                var sample = 1
                while (bounds.outWidth / (sample * 2) >= 500) sample *= 2
                BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample })
            }.getOrNull()
            if (bitmap == null) return@execute
            runOnUiThread { if (!isFinishing) into.setImageBitmap(bitmap) }
        }
    }

    private fun openPicture(ref: Api.ImageRef) {
        val overlay = FrameLayout(this).apply { setBackgroundColor(getColor(R.color.bg)) }
        val column = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(12), dp(10), dp(12), dp(14))
        }
        overlay.addView(column, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))

        val close = ImageView(this).apply {
            setImageResource(R.drawable.ic_close)
            setColorFilter(getColor(R.color.fg))
            contentDescription = getString(R.string.studio_close)
            setPadding(dp(10), dp(10), dp(10), dp(10))
            setOnClickListener { (overlay.parent as? ViewGroup)?.removeView(overlay) }
        }
        column.addView(close, LinearLayout.LayoutParams(dp(44), dp(44)))

        val picture = ImageView(this).apply { scaleType = ImageView.ScaleType.FIT_CENTER }
        column.addView(picture, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))

        val stamp = TextView(this).apply {
            text = if (ref.createdAt > 0) {
                SimpleDateFormat("d MMM yyyy", Locale.getDefault()).format(Date(ref.createdAt * 1000L))
            } else ""
            textSize = 12f
            setTextColor(getColor(R.color.muted))
            setPadding(0, dp(8), 0, dp(4))
        }
        column.addView(stamp)

        if (ref.prompt.isNotBlank()) {
            column.addView(TextView(this).apply {
                text = ref.prompt
                textSize = 12.5f
                maxLines = 3
                setTextColor(getColor(R.color.muted))
                setPadding(0, 0, 0, dp(8))
            })
        }

        val actions = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
        }
        var loaded: Bitmap? = null
        fun withBitmap(then: (Bitmap) -> Unit) {
            val ready = loaded
            if (ready != null) {
                then(ready)
                return
            }
            io.execute {
                val bitmap = runCatching {
                    val bytes = Api.withSession(prefs) { Api.imageBytes(ref.id) } ?: return@runCatching null
                    BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
                }.getOrNull()
                runOnUiThread {
                    if (bitmap == null) {
                        toast(getString(R.string.image_share_failed))
                        return@runOnUiThread
                    }
                    loaded = bitmap
                    picture.setImageBitmap(bitmap)
                    then(bitmap)
                }
            }
        }
        actions.addView(actionButton(getString(R.string.studio_edit)) {
            io.execute {
                val bytes = runCatching { Api.withSession(prefs) { Api.imageBytes(ref.id) } }.getOrNull()
                val base64 = if (bytes == null) "" else android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP)
                runOnUiThread {
                    if (base64.isEmpty()) {
                        toast(getString(R.string.image_share_failed))
                        return@runOnUiThread
                    }
                    startActivity(
                        Intent(this@ImagesActivity, MainActivity::class.java).apply {
                            putExtra(MainActivity.EXTRA_EDIT_IMAGE, base64)
                            putExtra(MainActivity.EXTRA_EDIT_MIME, ref.mime)
                            flags = Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
                        }
                    )
                    finish()
                }
            }
        })
        actions.addView(actionButton(getString(R.string.studio_download)) { withBitmap { bmp -> save(bmp) } })
        actions.addView(actionButton(getString(R.string.studio_share)) { withBitmap { bmp -> Images.share(this, bmp) } })
        column.addView(actions)

        // The editor: one transformation on the picture that is open, then it is kept in his
        // pictures so the site and the phone agree.
        column.addView(TextView(this).apply {
            text = getString(R.string.photo_edit_hint)
            textSize = 11.5f
            setTextColor(getColor(R.color.muted))
            setPadding(0, dp(12), 0, dp(6))
        })
        val edits = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
        }
        listOf(
            "remove-bg" to R.string.photo_remove_bg,
            "enhance" to R.string.photo_enhance,
            "grayscale" to R.string.photo_grayscale
        ).forEach { (op, label) ->
            edits.addView(actionButton(getString(label)) { applyEdit(ref, op, overlay) })
        }
        column.addView(edits)

        column.addView(TextView(this).apply {
            text = getString(R.string.studio_delete)
            textSize = 12.5f
            gravity = Gravity.CENTER
            setTextColor(Color.parseColor("#ef4444"))
            setPadding(0, dp(12), 0, dp(8))
            setOnClickListener { askDelete(ref, overlay) }
        })

        // The picture itself loads once, at full size.
        io.execute {
            val bytes = runCatching { Api.withSession(prefs) { Api.imageBytes(ref.id) } }.getOrNull()
            val bitmap = bytes?.let { runCatching { BitmapFactory.decodeByteArray(it, 0, it.size) }.getOrNull() }
            runOnUiThread {
                if (bitmap != null && !isFinishing) {
                    loaded = bitmap
                    picture.setImageBitmap(bitmap)
                }
            }
        }

        (findViewById<ViewGroup>(android.R.id.content)).addView(overlay, ViewGroup.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT
        ))
    }

    /** One edit on a stored picture: it goes up, comes back edited, and is saved as a new one. */
    private fun applyEdit(ref: Api.ImageRef, op: String, overlay: View) {
        toast(getString(R.string.photo_working))
        io.execute {
            val result = runCatching {
                val bytes = Api.withSession(prefs) { Api.imageBytes(ref.id) }
                    ?: throw Api.ApiException(getString(R.string.image_share_failed))
                val dataUri = "data:" + ref.mime + ";base64," +
                    android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP)
                val edited = Api.withSession(prefs) { Api.photoEdit(dataUri, op) }
                val editedBase64 = android.util.Base64.encodeToString(edited, android.util.Base64.NO_WRAP)
                Api.withSession(prefs) { Api.saveImage(ref.prompt + " — " + op, "image/png", editedBase64) }
            }
            runOnUiThread {
                if (isFinishing) return@runOnUiThread
                result.onSuccess {
                    toast(getString(R.string.photo_saved))
                    (overlay.parent as? ViewGroup)?.removeView(overlay)
                    reload()
                }.onFailure { toast((it as? Api.ApiException)?.message ?: getString(R.string.error_generic)) }
            }
        }
    }

    private fun actionButton(label: String, onClick: () -> Unit): TextView =
        TextView(this).apply {
            text = label
            textSize = 12f
            gravity = Gravity.CENTER
            setTextColor(getColor(R.color.fg))
            setBackgroundResource(R.drawable.pill_subtle)
            setPadding(dp(16), dp(10), dp(16), dp(10))
            setOnClickListener { onClick() }
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                marginStart = dp(4); marginEnd = dp(4)
            }
        }

    private fun save(bitmap: Bitmap) {
        io.execute {
            val result = Images.saveToGallery(this, bitmap)
            runOnUiThread {
                val error = result.error
                toast(if (error == null) getString(R.string.image_saved) else error.ifBlank { getString(R.string.image_share_failed) })
            }
        }
    }

    private fun askDelete(ref: Api.ImageRef, overlay: View) {
        AlertDialog.Builder(this)
            .setTitle(getString(R.string.image_delete_title))
            .setMessage(getString(R.string.image_delete_body))
            .setPositiveButton(getString(R.string.image_delete_yes)) { _, _ ->
                io.execute {
                    val removed = runCatching { Api.withSession(prefs) { Api.deleteImage(ref.id) } }.isSuccess
                    runOnUiThread {
                        toast(if (removed) getString(R.string.image_deleted) else getString(R.string.image_delete_refused))
                        if (removed) {
                            (overlay.parent as? ViewGroup)?.removeView(overlay)
                            reload()
                        }
                    }
                }
            }
            .setNegativeButton(android.R.string.cancel, null)
            .show()
    }

    // ---------- video ----------

    /** The prompt, the Create button, the wait with its Cancel, then the clips this account has. */
    private fun renderVideo() {
        grid.removeAllViews()

        val composer = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(2), dp(6), dp(2), dp(10))
        }
        val field = EditText(this).apply {
            hint = getString(R.string.studio_video_hint)
            textSize = 14f
            maxLines = 3
            setTextColor(getColor(R.color.fg))
            setHintTextColor(getColor(R.color.muted))
            setBackgroundResource(R.drawable.pill_subtle)
            setPadding(dp(14), dp(10), dp(14), dp(10))
            isEnabled = generating == null
        }
        composer.addView(field, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        val create = TextView(this).apply {
            text = getString(R.string.studio_video_create)
            textSize = 13f
            gravity = Gravity.CENTER
            setTextColor(getColor(R.color.fg))
            setBackgroundResource(R.drawable.pill_grey)
            setPadding(dp(14), dp(12), dp(14), dp(12))
            alpha = if (generating == null) 1f else 0.45f
            setOnClickListener {
                val brief = field.text.toString().trim()
                if (brief.isNotEmpty() && generating == null) {
                    field.setText("")
                    startVideo(brief)
                }
            }
        }
        composer.addView(
            create,
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT)
                .apply { marginStart = dp(6) }
        )
        grid.addView(composer)

        if (generating != null) grid.addView(generatingCard())

        if (loading) {
            grid.addView(centredNote(getString(R.string.studio_loading), ""))
            return
        }
        if (videos.isEmpty()) {
            grid.addView(centredNote(getString(R.string.studio_video_empty_title), getString(R.string.studio_video_empty_body)))
            return
        }
        videos.forEach { ref -> grid.addView(clipCard(ref)) }
    }

    private fun generatingCard(): LinearLayout =
        LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundResource(R.drawable.tile_bg)
            setPadding(dp(18), dp(18), dp(18), dp(16))
            addView(ProgressBar(this@ImagesActivity), LinearLayout.LayoutParams(dp(28), dp(28)))
            addView(TextView(this@ImagesActivity).apply {
                text = getString(R.string.studio_video_generating)
                textSize = 14f
                gravity = Gravity.CENTER
                setTextColor(getColor(R.color.fg))
                setPadding(0, dp(10), 0, 0)
            })
            addView(TextView(this@ImagesActivity).apply {
                text = genPrompt
                textSize = 12.5f
                gravity = Gravity.CENTER
                setTextColor(getColor(R.color.muted))
                setPadding(0, dp(6), 0, 0)
                maxLines = 2
            })
            addView(TextView(this@ImagesActivity).apply {
                text = getString(R.string.studio_video_wait_note)
                textSize = 11.5f
                gravity = Gravity.CENTER
                setTextColor(getColor(R.color.muted))
                setPadding(0, dp(6), 0, 0)
            })
            val cancel = TextView(this@ImagesActivity).apply {
                text = getString(R.string.studio_video_cancel)
                textSize = 12.5f
                gravity = Gravity.CENTER
                setTextColor(getColor(R.color.fg))
                setBackgroundResource(R.drawable.pill_subtle)
                setPadding(dp(18), dp(10), dp(18), dp(10))
                setOnClickListener { cancelVideo() }
            }
            addView(
                cancel,
                LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT)
                    .apply { topMargin = dp(14); gravity = Gravity.CENTER }
            )
        }

    private fun clipCard(ref: Api.VideoRef): LinearLayout =
        LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundResource(R.drawable.tile_bg)
            setPadding(dp(14), dp(14), dp(14), dp(14))
            setOnClickListener { openClip(ref) }
            val stage = TextView(this@ImagesActivity).apply {
                text = "\u25B6"
                textSize = 26f
                gravity = Gravity.CENTER
                setTextColor(getColor(R.color.muted))
                setPadding(0, dp(18), 0, dp(18))
            }
            addView(stage, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
            if (ref.prompt.isNotBlank()) addView(TextView(this@ImagesActivity).apply {
                text = ref.prompt
                textSize = 12.5f
                maxLines = 2
                setTextColor(getColor(R.color.fg))
            })
            addView(TextView(this@ImagesActivity).apply {
                text = when (ref.createdAt) {
                    0L -> ""
                    else -> SimpleDateFormat("d MMM yyyy", Locale.getDefault()).format(Date(ref.createdAt * 1000L))
                }
                textSize = 11.5f
                setTextColor(getColor(R.color.muted))
                setPadding(0, dp(4), 0, 0)
            })
        }

    private fun startVideo(brief: String) {
        generating = "starting"
        genPrompt = brief
        genStarted = System.currentTimeMillis()
        cancelled = false
        render()
        io.execute {
            val result = runCatching { Api.withSession(prefs) { Api.createVideo(brief) } }
            runOnUiThread {
                if (isFinishing) return@runOnUiThread
                result.onSuccess { project ->
                    generating = project
                    render()
                    startPolling(project)
                }.onFailure { err ->
                    generating = null
                    render()
                    toast(videoMessage(err.message ?: ""))
                }
            }
        }
    }

    // One poll at a time, the same rhythm as the site: the first after 3s, then every 5s.
    private fun startPolling(project: String) {
        val tick = object : Runnable {
            override fun run() {
                if (cancelled || generating == null) return
                io.execute {
                    val result = runCatching { Api.withSession(prefs) { Api.videoStatus(project) } }
                    runOnUiThread {
                        if (isFinishing || cancelled) return@runOnUiThread
                        val poll = result.getOrNull()
                        when (poll?.status) {
                            "done" -> {
                                generating = null
                                render()
                                toast(getString(R.string.studio_video_ready))
                                reload()
                            }
                            "error" -> {
                                generating = null
                                render()
                                toast(getString(R.string.studio_video_failed))
                            }
                            "running" -> {
                                if (System.currentTimeMillis() - genStarted > 6 * 60 * 1000L) {
                                    generating = null
                                    render()
                                    toast(getString(R.string.studio_video_too_long))
                                } else {
                                    handler.postDelayed(this, 5000)
                                }
                            }
                            // A failed poll is not a failed clip: keep waiting.
                            else -> handler.postDelayed(this, 8000)
                        }
                    }
                }
            }
        }
        handler.postDelayed(tick, 3000)
    }

    private fun cancelVideo() {
        cancelled = true
        handler.removeCallbacksAndMessages(null)
        generating = null
        render()
        toast(getString(R.string.studio_video_cancelled))
    }

    private fun videoMessage(code: String): String = when (code) {
        "video-daily" -> getString(R.string.studio_video_daily)
        "video-busy" -> getString(R.string.studio_video_busy)
        "video-unavailable" -> getString(R.string.studio_video_unavailable)
        "video-timeout" -> getString(R.string.studio_video_too_long)
        else -> getString(R.string.studio_video_failed)
    }

    /** The clip as a local file, fetched once and kept for this run of the app. */
    private fun clipFile(ref: Api.VideoRef): File? {
        val dir = File(cacheDir, "clips").apply { mkdirs() }
        val target = File(dir, ref.id + ".mp4")
        if (target.exists() && target.length() > 0L) return target
        val bytes = runCatching { Api.withSession(prefs) { Api.videoBytes(ref.id) } }.getOrNull() ?: return null
        if (bytes.isEmpty()) return null
        return runCatching { target.writeBytes(bytes); target }.getOrNull()
    }

    private fun openClip(ref: Api.VideoRef) {
        val overlay = FrameLayout(this).apply { setBackgroundColor(getColor(R.color.bg)) }
        val column = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(12), dp(10), dp(12), dp(14))
        }
        overlay.addView(column, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))

        val close = ImageView(this).apply {
            setImageResource(R.drawable.ic_close)
            setColorFilter(getColor(R.color.fg))
            contentDescription = getString(R.string.studio_close)
            setPadding(dp(10), dp(10), dp(10), dp(10))
            setOnClickListener { (overlay.parent as? ViewGroup)?.removeView(overlay) }
        }
        column.addView(close, LinearLayout.LayoutParams(dp(44), dp(44)))

        val player = VideoView(this)
        column.addView(player, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))

        val note = TextView(this).apply {
            text = getString(R.string.studio_loading)
            textSize = 12.5f
            setTextColor(getColor(R.color.muted))
            setPadding(0, dp(8), 0, 0)
            maxLines = 3
        }
        column.addView(note)

        val actions = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(0, dp(10), 0, 0)
        }
        actions.addView(actionButton(getString(R.string.studio_download)) { downloadClip(ref, note) })
        actions.addView(actionButton(getString(R.string.studio_video_delete)) { askDeleteVideo(ref, overlay) })
        column.addView(actions)

        (findViewById<ViewGroup>(android.R.id.content)).addView(
            overlay,
            ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        )

        io.execute {
            val file = clipFile(ref)
            runOnUiThread {
                if (isFinishing) return@runOnUiThread
                if (file == null) {
                    note.text = getString(R.string.studio_video_play_failed)
                } else {
                    note.text = ref.prompt
                    player.setOnErrorListener { _, _, _ ->
                        note.text = getString(R.string.studio_video_play_failed)
                        true
                    }
                    player.setVideoPath(file.absolutePath)
                    player.start()
                }
            }
        }
    }

    private fun downloadClip(ref: Api.VideoRef, note: TextView) {
        note.text = getString(R.string.studio_loading)
        io.execute {
            val file = clipFile(ref)
            val saved = file != null && runCatching { saveVideoToDownloads(file, ref) }.isSuccess
            runOnUiThread {
                if (isFinishing) return@runOnUiThread
                note.text = ref.prompt
                toast(getString(if (saved) R.string.studio_video_downloaded else R.string.studio_video_download_failed))
            }
        }
    }

    private fun saveVideoToDownloads(file: File, ref: Api.VideoRef) {
        val name = (ref.prompt.ifBlank { "sora-video" }.take(40).replace(Regex("[^\\w\\-]+"), "-").trim('-')
            .ifBlank { "sora-video" }) + ".mp4"
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val values = ContentValues().apply {
                put(MediaStore.Video.Media.DISPLAY_NAME, name)
                put(MediaStore.Video.Media.MIME_TYPE, "video/mp4")
                put(MediaStore.Video.Media.RELATIVE_PATH, "Movies/Sora")
            }
            val uri = contentResolver.insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, values)
                ?: throw IllegalStateException("no place to save it")
            contentResolver.openOutputStream(uri)?.use { out -> file.inputStream().use { it.copyTo(out) } }
                ?: throw IllegalStateException("no stream")
        } else {
            @Suppress("DEPRECATION")
            val dir = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MOVIES), "Sora")
            dir.mkdirs()
            file.copyTo(File(dir, name), overwrite = true)
        }
    }

    private fun askDeleteVideo(ref: Api.VideoRef, overlay: View) {
        AlertDialog.Builder(this)
            .setMessage(getString(R.string.studio_video_delete_confirm))
            .setPositiveButton(getString(R.string.studio_video_delete)) { _, _ ->
                io.execute {
                    val removed = runCatching { Api.withSession(prefs) { Api.deleteVideo(ref.id) } }.isSuccess
                    runOnUiThread {
                        toast(if (removed) getString(R.string.image_deleted) else getString(R.string.image_delete_refused))
                        if (removed) {
                            (overlay.parent as? ViewGroup)?.removeView(overlay)
                            videos = videos.filter { it.id != ref.id }
                            render()
                        }
                    }
                }
            }
            .setNegativeButton(android.R.string.cancel, null)
            .show()
    }

    /** One teardown: stop the waiting render, the player and any recording. */
    override fun onDestroy() {
        cancelled = true
        handler.removeCallbacksAndMessages(null)
        stopAudio()
        recorder?.let { rec ->
            runCatching { rec.stop() }
            runCatching { rec.release() }
        }
        recorder = null
        super.onDestroy()
    }

    private fun toast(text: String) {
        Toast.makeText(this, text, Toast.LENGTH_LONG).show()
    }

    // ---------- voice ----------

    private fun card(): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setBackgroundResource(R.drawable.tile_bg)
        setPadding(dp(14), dp(14), dp(14), dp(14))
        layoutParams = LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ).apply { topMargin = dp(10) }
    }

    private fun sectionTitle(text: String): TextView = TextView(this).apply {
        this.text = text
        textSize = 14f
        setTextColor(getColor(R.color.fg))
    }

    private fun sectionHint(text: String): TextView = TextView(this).apply {
        this.text = text
        textSize = 12.5f
        setTextColor(getColor(R.color.muted))
        setPadding(0, dp(6), 0, 0)
    }

    private fun pill(label: String, onClick: () -> Unit): TextView = TextView(this).apply {
        text = label
        textSize = 12.5f
        gravity = Gravity.CENTER
        setTextColor(getColor(R.color.fg))
        setBackgroundResource(R.drawable.pill_subtle)
        setPadding(dp(14), dp(10), dp(14), dp(10))
        setOnClickListener { onClick() }
        layoutParams = LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ).apply { marginEnd = dp(8) }
    }

    /** The voice tab: hear a line read out, and turn a recording into text. */
    private fun buildVoicePanel(): LinearLayout {
        val panel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(10), 0, dp(10), dp(24))
            visibility = View.GONE
        }

        val hear = card()
        hear.addView(sectionTitle(getString(R.string.voice_hear_title)))
        hear.addView(sectionHint(getString(R.string.voice_hear_hint)))
        voiceText = EditText(this).apply {
            hint = getString(R.string.voice_hear_placeholder)
            setTextColor(getColor(R.color.fg))
            setHintTextColor(getColor(R.color.muted))
            textSize = 14f
            minLines = 3
            gravity = Gravity.TOP or Gravity.START
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE
            setPadding(dp(10), dp(10), dp(10), dp(10))
            setBackgroundResource(R.drawable.pill_subtle)
        }
        hear.addView(voiceText, LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        ).apply { topMargin = dp(10) })
        val hearRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(0, dp(10), 0, 0)
        }
        hearRow.addView(pill(getString(R.string.voice_read)) { readAloud() })
        playButton = pill(getString(R.string.voice_play)) { playAudio() }
        shareButton = pill(getString(R.string.voice_share)) { shareAudio() }
        playButton?.let { hearRow.addView(it) }
        shareButton?.let { hearRow.addView(it) }
        hear.addView(hearRow)
        panel.addView(hear)

        val write = card()
        write.addView(sectionTitle(getString(R.string.voice_write_title)))
        write.addView(sectionHint(getString(R.string.voice_write_hint)))
        val writeRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(0, dp(10), 0, 0)
        }
        recordButton = pill(getString(R.string.voice_record)) { toggleRecording() }
        recordButton?.let { writeRow.addView(it) }
        write.addView(writeRow)
        transcript = TextView(this).apply {
            textSize = 13.5f
            setTextColor(getColor(R.color.fg))
            setPadding(0, dp(10), 0, 0)
            visibility = View.GONE
        }
        transcript?.let { write.addView(it) }
        val copyRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(0, dp(10), 0, 0)
        }
        copyButton = pill(getString(R.string.voice_copy)) { copyTranscript() }
        copyButton?.let { copyRow.addView(it) }
        write.addView(copyRow)
        panel.addView(write)

        voiceStatus = TextView(this).apply {
            textSize = 12f
            gravity = Gravity.CENTER
            setTextColor(getColor(R.color.muted))
            setPadding(0, dp(12), 0, 0)
        }
        voiceStatus?.let { panel.addView(it) }
        paintVoice()
        return panel
    }

    private fun paintVoice() {
        playButton?.alpha = if (lastAudio != null) 1f else 0.4f
        shareButton?.alpha = if (lastAudio != null) 1f else 0.4f
        copyButton?.alpha = if (transcript?.text.isNullOrBlank()) 0.4f else 1f
    }

    private fun say(text: String) {
        voiceStatus?.text = text
    }

    private fun reason(error: Throwable): String =
        (error as? Api.ApiException)?.message ?: getString(R.string.error_generic)

    private fun readAloud() {
        val line = voiceText?.text?.toString()?.trim().orEmpty()
        if (line.isEmpty()) {
            say(getString(R.string.voice_nothing))
            return
        }
        if (line.length > 600) {
            say(getString(R.string.voice_too_long))
            return
        }
        say(getString(R.string.voice_reading))
        io.execute {
            val result = runCatching { Api.withSession(prefs) { Api.speechOut(line) } }
            runOnUiThread {
                if (isFinishing) return@runOnUiThread
                result.onSuccess { out ->
                    val dir = File(cacheDir, "shared").apply { mkdirs() }
                    val file = File(dir, "sora-voice-" + System.currentTimeMillis() + ".wav")
                    file.writeBytes(out.audio)
                    lastAudio = file
                    say(getString(if (out.lang == "ar") R.string.voice_lang_ar else R.string.voice_lang_en))
                    paintVoice()
                    playAudio()
                }.onFailure { say(reason(it)) }
            }
        }
    }

    private fun playAudio() {
        val file = lastAudio ?: return
        stopAudio()
        val mp = MediaPlayer()
        player = mp
        try {
            mp.setDataSource(file.absolutePath)
            mp.setOnCompletionListener { stopAudio() }
            mp.prepare()
            mp.start()
        } catch (e: Exception) {
            say(getString(R.string.voice_play_failed))
            stopAudio()
        }
    }

    private fun stopAudio() {
        val mp = player ?: return
        player = null
        runCatching { if (mp.isPlaying) mp.stop() }
        runCatching { mp.release() }
    }

    private fun shareAudio() {
        val file = lastAudio ?: return
        try {
            val uri = FileProvider.getUriForFile(this, packageName + ".fileprovider", file)
            val send = Intent(Intent.ACTION_SEND).apply {
                type = "audio/wav"
                putExtra(Intent.EXTRA_STREAM, uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            startActivity(Intent.createChooser(send, null))
        } catch (e: Exception) {
            say(getString(R.string.voice_share_failed))
        }
    }

    private fun toggleRecording() {
        if (recorder != null) {
            stopRecording()
            return
        }
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), MIC_REQUEST)
            return
        }
        startRecording()
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode != MIC_REQUEST) return
        if (grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) startRecording()
        else say(getString(R.string.voice_mic_needed))
    }

    @Suppress("DEPRECATION")
    private fun startRecording() {
        val file = File(cacheDir, "sora-recording-" + System.currentTimeMillis() + ".m4a")
        val rec = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) MediaRecorder(this) else MediaRecorder()
        try {
            rec.setAudioSource(MediaRecorder.AudioSource.MIC)
            rec.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
            rec.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
            rec.setOutputFile(file.absolutePath)
            rec.prepare()
            rec.start()
        } catch (e: Exception) {
            runCatching { rec.release() }
            say(getString(R.string.voice_record_failed))
            return
        }
        recorder = rec
        recordingFile = file
        recordButton?.text = getString(R.string.voice_stop)
        say(getString(R.string.voice_recording))
    }

    private fun stopRecording() {
        val rec = recorder ?: return
        recorder = null
        runCatching { rec.stop() }
        runCatching { rec.release() }
        recordButton?.text = getString(R.string.voice_record)
        val file = recordingFile
        recordingFile = null
        if (file == null || !file.exists() || file.length() < 1000L) {
            say(getString(R.string.voice_recording_empty))
            return
        }
        say(getString(R.string.voice_writing))
        io.execute {
            val result = runCatching { Api.withSession(prefs) { Api.speechIn(file.readBytes(), "audio/mp4") } }
            runOnUiThread {
                if (isFinishing) return@runOnUiThread
                result.onSuccess { said ->
                    transcript?.text = said
                    transcript?.visibility = View.VISIBLE
                    say("")
                    paintVoice()
                }.onFailure { say(reason(it)) }
            }
        }
    }

    private fun copyTranscript() {
        val said = transcript?.text?.toString().orEmpty()
        if (said.isBlank()) return
        val clip = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        clip.setPrimaryClip(ClipData.newPlainText("Sora", said))
        say(getString(R.string.voice_copied))
    }

    private companion object {
        const val MIC_REQUEST = 7
    }
}
