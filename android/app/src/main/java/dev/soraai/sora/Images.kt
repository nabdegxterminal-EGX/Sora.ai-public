package dev.soraai.sora

import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import androidx.core.content.FileProvider
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** Saving a generated image to the phone's gallery and sharing it out. */
object Images {

    private fun stamp(): String =
        "sora-" + SimpleDateFormat("yyyyMMdd-HHmmss", Locale.US).format(Date())

    /** Outcome of a save: the gallery uri on success, or a reason the user can act on. */
    data class SaveResult(val uri: Uri?, val error: String?)

    /**
     * Writes the bitmap into the shared Pictures/Sora collection.
     * Android 10+: MediaStore with RELATIVE_PATH and IS_PENDING, then the pending flag is cleared
     * and checked, and the file is scanned so the gallery indexes it.
     * Android 9 and older: the public Pictures/Sora folder, which needs WRITE_EXTERNAL_STORAGE.
     * Every failure is returned as a reason; nothing is swallowed.
     */
    fun saveToGallery(context: Context, bitmap: Bitmap): SaveResult {
        val name = stamp() + ".png"
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) saveViaMediaStore(context, bitmap, name)
        else saveToPublicPictures(context, bitmap, name)
    }

    private fun saveViaMediaStore(context: Context, bitmap: Bitmap, name: String): SaveResult {
        val resolver = context.contentResolver
        val values = ContentValues().apply {
            put(MediaStore.Images.Media.DISPLAY_NAME, name)
            put(MediaStore.Images.Media.MIME_TYPE, "image/png")
            put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/Sora")
            put(MediaStore.Images.Media.IS_PENDING, 1)
        }
        val uri = try {
            resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values)
        } catch (e: Exception) {
            return SaveResult(null, "Android refused the gallery entry: ${e.message ?: e.javaClass.simpleName}")
        } ?: return SaveResult(null, "Android returned no gallery entry for the image.")

        val written = try {
            resolver.openOutputStream(uri)?.use { out -> bitmap.compress(Bitmap.CompressFormat.PNG, 100, out) } ?: false
        } catch (e: Exception) {
            false
        }
        if (!written) {
            runCatching { resolver.delete(uri, null, null) }
            return SaveResult(null, "Could not write the image bytes into the gallery entry.")
        }

        // Clearing IS_PENDING is what makes the image visible to other apps. Check it took.
        val cleared = runCatching {
            resolver.update(uri, ContentValues().apply { put(MediaStore.Images.Media.IS_PENDING, 0) }, null, null)
        }.getOrDefault(0)
        val stillPending = runCatching {
            resolver.query(uri, arrayOf(MediaStore.Images.Media.IS_PENDING), null, null, null)?.use { c ->
                if (c.moveToFirst()) c.getInt(0) == 1 else false
            } ?: false
        }.getOrDefault(false)
        if (cleared == 0 || stillPending) {
            return SaveResult(uri, "Saved, but the gallery is still hiding it (pending flag would not clear).")
        }

        // Ask the media scanner to index it, which is what gallery apps read.
        runCatching {
            resolver.query(uri, arrayOf(MediaStore.Images.Media.DATA), null, null, null)?.use { c ->
                if (c.moveToFirst()) {
                    val path = c.getString(0)
                    if (!path.isNullOrBlank()) {
                        MediaScannerConnection.scanFile(context, arrayOf(path), arrayOf("image/png"), null)
                    }
                }
            }
        }
        return SaveResult(uri, null)
    }

    @Suppress("DEPRECATION")
    private fun saveToPublicPictures(context: Context, bitmap: Bitmap, name: String): SaveResult {
        val granted = context.checkSelfPermission(android.Manifest.permission.WRITE_EXTERNAL_STORAGE) ==
            android.content.pm.PackageManager.PERMISSION_GRANTED
        if (!granted) {
            return SaveResult(null, "Storage permission is off, so nothing can be saved to the gallery.")
        }
        val dir = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES), "Sora")
        if (!dir.exists() && !dir.mkdirs()) {
            return SaveResult(null, "Could not create the Pictures/Sora folder.")
        }
        val file = File(dir, name)
        val written = runCatching { file.outputStream().use { out -> bitmap.compress(Bitmap.CompressFormat.PNG, 100, out) } }
            .getOrDefault(false)
        if (!written) return SaveResult(null, "Could not write the file into Pictures/Sora.")
        MediaScannerConnection.scanFile(context, arrayOf(file.absolutePath), arrayOf("image/png"), null)
        return SaveResult(Uri.fromFile(file), null)
    }

    /** Hands the bitmap to whatever app the user picks. */
    fun share(context: Context, bitmap: Bitmap) {
        try {
            val dir = File(context.cacheDir, "shared").apply { mkdirs() }
            val file = File(dir, stamp() + ".png")
            file.outputStream().use { out -> bitmap.compress(Bitmap.CompressFormat.PNG, 100, out) }
            val uri = FileProvider.getUriForFile(context, context.packageName + ".fileprovider", file)
            val send = Intent(Intent.ACTION_SEND).apply {
                type = "image/png"
                putExtra(Intent.EXTRA_STREAM, uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            context.startActivity(
                Intent.createChooser(send, null).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            )
        } catch (e: Exception) {
            // Nothing to do: the chooser failing is not worth crashing the chat over.
        }
    }

    /** Remembers which images are already in the gallery, keyed by their bytes. */
    private val savedUris = HashMap<String, Uri>()

    fun keyOf(data: String): String = Integer.toHexString(data.hashCode()) + ":" + data.length

    fun rememberSave(key: String, uri: Uri) { savedUris[key] = uri }

    fun knownSave(key: String): Uri? = savedUris[key]

    fun forgetSave(key: String) { savedUris.remove(key) }

    /** True when a previously saved image is still on the phone (the user may have deleted it). */
    fun stillThere(context: Context, uri: Uri): Boolean = try {
        context.contentResolver.query(uri, arrayOf(MediaStore.Images.Media._ID), null, null, null)
            ?.use { it.moveToFirst() } ?: false
    } catch (e: Exception) {
        false
    }

    /** Images the app keeps for itself. Nothing written here reaches the phone's gallery. */
    private fun insideRoot(context: Context): File = File(context.filesDir, "images").apply { mkdirs() }

    /** One folder per account, so a second account on the same phone never sees the first one's images. */
    private fun insideDir(context: Context, account: String): File =
        File(insideRoot(context), if (account.isBlank()) "signed-out" else account).apply { mkdirs() }

    fun insideFile(context: Context, account: String, data: String): File =
        File(insideDir(context, account), keyOf(data) + ".png")

    /**
     * Images from builds before the per-account folders sat loose in filesDir/images. They were made on
     * whichever account was signed in at the time; hand them to the current one instead of losing them.
     */
    fun adoptLegacy(context: Context, account: String) {
        try {
            val root = insideRoot(context)
            val loose = root.listFiles()?.filter { it.isFile && it.length() > 0 } ?: return
            if (loose.isEmpty()) return
            val target = insideDir(context, account)
            loose.forEach { file ->
                val dest = File(target, file.name)
                if (!dest.exists()) file.renameTo(dest) else file.delete()
            }
        } catch (e: Exception) {
            // A failed migration just means those old files stay unlisted.
        }
    }

    /** Keeps a generated image inside the app. Returns the file, or null when it could not be written. */
    fun storeInside(context: Context, account: String, data: String): File? {
        if (data.isBlank()) return null
        val file = insideFile(context, account, data)
        if (file.exists() && file.length() > 0) return file
        return try {
            val bytes = android.util.Base64.decode(data, android.util.Base64.DEFAULT)
            file.outputStream().use { it.write(bytes) }
            if (file.length() > 0) file else null
        } catch (e: Exception) {
            null
        }
    }

    /** Everything the app is holding, newest first. This is what the Images screen shows. */
    /**
     * Only what Sora itself put in this account's folder. A picked document or a phone photo is not
     * Sora content and must not appear in the Library.
     */
    fun insideImages(context: Context, account: String): List<File> =
        (insideDir(context, account).listFiles() ?: emptyArray())
            .filter { it.isFile && it.length() > 0 && OWN_NAME.matches(it.name) }
            .sortedByDescending { it.lastModified() }

    /** The names [keyOf] produces: a hex hash, a colon, the byte length, then .png. */
    private val OWN_NAME = Regex("^[0-9a-f]+:\\d+\\.png$")

    fun deleteInside(file: File): Boolean = try {
        file.delete()
    } catch (e: Exception) {
        false
    }

    /** Gallery images this app saved, newest first. */
    fun savedImages(context: Context): List<Uri> {
        val out = ArrayList<Uri>()
        try {
            val projection = arrayOf(MediaStore.Images.Media._ID)
            // The Images screen is a view of the Pictures/Sora folder, not of a name pattern.
            val selection: String
            val args: Array<String>
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                selection = "${MediaStore.Images.Media.RELATIVE_PATH} LIKE ?"
                args = arrayOf(Environment.DIRECTORY_PICTURES + "/Sora%")
            } else {
                selection = "${MediaStore.Images.Media.DATA} LIKE ?"
                args = arrayOf("%/" + Environment.DIRECTORY_PICTURES + "/Sora/%")
            }
            val sort = "${MediaStore.Images.Media.DATE_ADDED} DESC"
            context.contentResolver.query(
                MediaStore.Images.Media.EXTERNAL_CONTENT_URI, projection, selection, args, sort
            )?.use { c ->
                val idCol = c.getColumnIndexOrThrow(MediaStore.Images.Media._ID)
                while (c.moveToNext()) {
                    out.add(Uri.withAppendedPath(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, c.getLong(idCol).toString()))
                }
            }
        } catch (e: Exception) {
            // Empty grid is the right answer when the query fails.
        }
        return out
    }
}
