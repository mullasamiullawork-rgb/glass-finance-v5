package com.samiulla.glassfinance.backup

import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Automatic local backups of the whole ledger (the web layer's JSON state).
 *
 * Two places, so a backup survives as much as possible:
 *  1. App storage: files/backups/ — survives every app update and is included in Android's
 *     Google backup. Keeps the newest [KEEP_HOURLY] hourly snapshots and [KEEP_DAILY] daily ones,
 *     plus every "pre-migration" snapshot taken right before a data upgrade.
 *  2. Documents/FinanceTracker/ (Android 10+) — a plain JSON file per day in the phone's shared
 *     Documents folder. It stays on the phone even if the app is uninstalled, so it can be picked
 *     with "Restore from a file" after a reinstall. Keeps the newest [KEEP_DOCUMENTS] days.
 *
 * Nothing here ever deletes a backup except old automatic snapshots beyond those limits.
 */
class LedgerBackups(private val ctx: Context, private val clock: () -> Long = { System.currentTimeMillis() }) {

    data class Item(val id: String, val source: String, val name: String, val modified: Long, val size: Long)

    val dir: File get() = File(ctx.filesDir, "backups").apply { mkdirs() }

    /** Writes the hourly + daily snapshots in app storage. Returns the hourly file. */
    fun writeInternal(json: String): File {
        val now = Date(clock())
        val hour = SimpleDateFormat("yyyyMMdd-HH", Locale.US).format(now)
        val day = SimpleDateFormat("yyyyMMdd", Locale.US).format(now)
        val hourly = File(dir, "auto-$hour.json")
        atomicWrite(hourly, json)
        atomicWrite(File(dir, "daily-$day.json"), json)
        prune("auto-", KEEP_HOURLY)
        prune("daily-", KEEP_DAILY)
        return hourly
    }

    /** A snapshot taken right before stored data is upgraded to a newer format. Never pruned automatically. */
    fun writePreMigration(json: String, label: String): File {
        val safe = label.replace(Regex("[^A-Za-z0-9_.-]"), "_").take(40)
        val stamp = SimpleDateFormat("yyyyMMdd-HHmmss", Locale.US).format(Date(clock()))
        val f = File(dir, "premigration-$safe-$stamp.json")
        atomicWrite(f, json)
        return f
    }

    /** Copies the ledger to Documents/FinanceTracker/FinanceTracker-backup-YYYY-MM-DD.json. Android 10+ only. */
    fun writeDocuments(json: String): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return false
        return try {
            val day = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date(clock()))
            val name = "$DOC_PREFIX$day.json"
            val resolver = ctx.contentResolver
            val collection = MediaStore.Files.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
            val existing = findDocument(collection, name)
            val uri = existing ?: resolver.insert(collection, ContentValues().apply {
                put(MediaStore.MediaColumns.DISPLAY_NAME, name)
                put(MediaStore.MediaColumns.MIME_TYPE, "application/json")
                put(MediaStore.MediaColumns.RELATIVE_PATH, DOC_DIR)
                put(MediaStore.MediaColumns.IS_PENDING, 1)
            }) ?: return false
            resolver.openOutputStream(uri, "wt")?.use { it.write(json.toByteArray(Charsets.UTF_8)) } ?: return false
            if (existing == null) resolver.update(uri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
            pruneDocuments(collection)
            true
        } catch (e: Exception) {
            false
        }
    }

    /** Every backup this install can read, newest first. */
    fun list(): List<Item> {
        val out = mutableListOf<Item>()
        dir.listFiles { f -> f.isFile && f.name.endsWith(".json") }?.forEach {
            out += Item("internal:" + it.name, "internal", it.name, it.lastModified(), it.length())
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            try {
                val collection = MediaStore.Files.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
                queryDocuments(collection).forEach { (id, name, modified, size) ->
                    out += Item("documents:$id", "documents", name, modified, size)
                }
            } catch (_: Exception) {}
        }
        return out.sortedByDescending { it.modified }
    }

    fun read(id: String): String? {
        return when {
            id.startsWith("internal:") -> {
                val name = id.removePrefix("internal:")
                if (name.contains('/') || name.contains("..")) return null
                val f = File(dir, name)
                if (f.isFile) f.readText(Charsets.UTF_8) else null
            }
            id.startsWith("documents:") && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q -> try {
                val rowId = id.removePrefix("documents:").toLong()
                val uri = ContentUris.withAppendedId(MediaStore.Files.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), rowId)
                ctx.contentResolver.openInputStream(uri)?.use { it.readBytes().toString(Charsets.UTF_8) }
            } catch (_: Exception) { null }
            else -> null
        }
    }

    private fun atomicWrite(target: File, text: String) {
        val tmp = File(target.parentFile, target.name + ".tmp")
        tmp.writeText(text, Charsets.UTF_8)
        if (!tmp.renameTo(target)) {
            target.writeText(text, Charsets.UTF_8)
            tmp.delete()
        }
    }

    private fun prune(prefix: String, keep: Int) {
        val files = dir.listFiles { f -> f.isFile && f.name.startsWith(prefix) && f.name.endsWith(".json") } ?: return
        files.sortedByDescending { it.name }.drop(keep).forEach { it.delete() }
    }

    private fun findDocument(collection: Uri, name: String): Uri? {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return null
        ctx.contentResolver.query(
            collection, arrayOf(MediaStore.MediaColumns._ID),
            "${MediaStore.MediaColumns.RELATIVE_PATH}=? AND ${MediaStore.MediaColumns.DISPLAY_NAME}=?",
            arrayOf(DOC_DIR, name), null,
        )?.use { c -> if (c.moveToFirst()) return ContentUris.withAppendedId(collection, c.getLong(0)) }
        return null
    }

    private fun queryDocuments(collection: Uri): List<DocRow> {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return emptyList()
        val rows = mutableListOf<DocRow>()
        ctx.contentResolver.query(
            collection,
            arrayOf(MediaStore.MediaColumns._ID, MediaStore.MediaColumns.DISPLAY_NAME, MediaStore.MediaColumns.DATE_MODIFIED, MediaStore.MediaColumns.SIZE),
            "${MediaStore.MediaColumns.RELATIVE_PATH}=? AND ${MediaStore.MediaColumns.DISPLAY_NAME} LIKE ?",
            arrayOf(DOC_DIR, "$DOC_PREFIX%"), "${MediaStore.MediaColumns.DISPLAY_NAME} DESC",
        )?.use { c ->
            while (c.moveToNext()) rows += DocRow(c.getLong(0), c.getString(1) ?: "", c.getLong(2) * 1000L, c.getLong(3))
        }
        return rows
    }

    private fun pruneDocuments(collection: Uri) {
        queryDocuments(collection).sortedByDescending { it.name }.drop(KEEP_DOCUMENTS).forEach {
            try { ctx.contentResolver.delete(ContentUris.withAppendedId(collection, it.id), null, null) } catch (_: Exception) {}
        }
    }

    private data class DocRow(val id: Long, val name: String, val modified: Long, val size: Long)

    companion object {
        const val KEEP_HOURLY = 12
        const val KEEP_DAILY = 14
        const val KEEP_DOCUMENTS = 7
        const val DOC_PREFIX = "FinanceTracker-backup-"
        val DOC_DIR: String = Environment.DIRECTORY_DOCUMENTS + "/FinanceTracker/"
    }
}
