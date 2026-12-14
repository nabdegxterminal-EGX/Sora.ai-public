package dev.soraai.sora

import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import java.io.File

/**
 * Writes the deck PDF where he can find it. Android 10+ goes through MediaStore Downloads so no
 * storage permission is needed and the file shows up in the Downloads app; older versions write the
 * public Downloads/Sora folder. Every failure comes back as a reason, never as silence.
 */
object DeckSave {
    data class Result(val uri: Uri?, val path: String?, val error: String?)

    fun savePdf(context: Context, bytes: ByteArray, name: String): Result {
        if (bytes.isEmpty()) return Result(null, null, "The PDF came back empty.")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val resolver = context.contentResolver
            val values = ContentValues().apply {
                put(MediaStore.Downloads.DISPLAY_NAME, name)
                put(MediaStore.Downloads.MIME_TYPE, "application/pdf")
                put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Sora")
                put(MediaStore.Downloads.IS_PENDING, 1)
            }
            val uri = runCatching { resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) }
                .getOrNull()
                ?: return Result(null, null, "Android returned no Downloads entry for the deck.")
            val wrote = runCatching {
                resolver.openOutputStream(uri)?.use { out -> out.write(bytes) } != null
            }.getOrDefault(false)
            if (!wrote) {
                runCatching { resolver.delete(uri, null, null) }
                return Result(null, null, "Could not write the deck into the Downloads entry.")
            }
            val cleared = runCatching {
                resolver.update(uri, ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }, null, null)
            }.getOrDefault(0)
            if (cleared == 0) {
                return Result(uri, "Downloads/Sora/$name", "Saved, but Downloads may still be hiding it.")
            }
            return Result(uri, "Downloads/Sora/$name", null)
        }
        val dir = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "Sora")
        if (!dir.exists() && !dir.mkdirs()) return Result(null, null, "Could not create the Sora folder in Downloads.")
        val file = File(dir, name)
        return runCatching {
            file.writeBytes(bytes)
            Result(Uri.fromFile(file), file.absolutePath, null)
        }.getOrElse { Result(null, null, it.message ?: it.javaClass.simpleName) }
    }
}
