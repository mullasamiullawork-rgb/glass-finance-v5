package com.samiulla.glassfinance.autotrack.data

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import androidx.test.core.app.ApplicationProvider
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

/**
 * Room upgrade safety. For every committed schema (android/app/schemas/.../N.json) a database is built exactly
 * as that app version left it, filled with a row in every table, then opened with the CURRENT app's Room
 * builder. Every row must still be there: no destructive migration, no missing migration.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class DbMigrationTest {
    private lateinit var ctx: Context
    private val dbName = "migration-test.db"
    private val schemaDir = File("schemas/" + GlassDb::class.java.name)

    @Before fun setUp() { ctx = ApplicationProvider.getApplicationContext(); ctx.deleteDatabase(dbName) }
    @After fun tearDown() { ctx.deleteDatabase(dbName) }

    private fun schema(v: Int) = JSONObject(File(schemaDir, "$v.json").readText()).getJSONObject("database")

    @Test fun schemaFileExistsForEveryVersion() {
        assertTrue("Room schema dir missing: ${schemaDir.absolutePath}", schemaDir.isDirectory)
        for (v in 1..GLASS_DB_VERSION) assertTrue("schema $v.json missing — commit android/app/schemas", File(schemaDir, "$v.json").isFile)
    }

    @Test fun everyVersionStepHasAMigration() {
        for (v in 1 until GLASS_DB_VERSION) {
            assertTrue("No Migration($v, ${v + 1}) in GlassDb.MIGRATIONS — data would be lost",
                GlassDb.MIGRATIONS.any { it.startVersion == v && it.endVersion == v + 1 })
        }
    }

    @Test fun everyPastSchemaUpgradesToCurrentWithAllRowsKept() {
        for (v in 1..GLASS_DB_VERSION) {
            ctx.deleteDatabase(dbName)
            val s = schema(v)
            val counts = createOldDatabase(s, v)
            val db = GlassDb.builder(ctx, dbName).allowMainThreadQueries().build()
            try {
                val sdb = db.openHelper.writableDatabase
                assertEquals(GLASS_DB_VERSION, sdb.version)
                for ((table, n) in counts) {
                    sdb.query("SELECT COUNT(*) FROM `$table`").use { c ->
                        assertTrue(c.moveToFirst())
                        assertEquals("rows in $table after upgrading from v$v", n, c.getInt(0))
                    }
                }
                if (counts.containsKey("app_state")) assertEquals("{\"schema\":2,\"marker\":\"keep-me\"}", db.dao().state("ledger")?.json)
            } finally { db.close() }
        }
    }

    /** Builds the database exactly as the app at schema [version] did, plus one row per table. Returns rows per table. */
    private fun createOldDatabase(s: JSONObject, version: Int): Map<String, Int> {
        val file = ctx.getDatabasePath(dbName).apply { parentFile?.mkdirs() }
        val db = SQLiteDatabase.openOrCreateDatabase(file, null)
        val counts = mutableMapOf<String, Int>()
        try {
            val entities = s.getJSONArray("entities")
            for (i in 0 until entities.length()) {
                val e = entities.getJSONObject(i)
                val table = e.getString("tableName")
                db.execSQL(e.getString("createSql").replace("\${TABLE_NAME}", table))
                e.optJSONArray("indices")?.let { idx ->
                    for (j in 0 until idx.length()) {
                        val ix = idx.getJSONObject(j)
                        db.execSQL(ix.getString("createSql").replace("\${TABLE_NAME}", table).replace("\${INDEX_NAME}", ix.getString("name")))
                    }
                }
                val cv = ContentValues()
                val fields = e.getJSONArray("fields")
                for (j in 0 until fields.length()) {
                    val f = fields.getJSONObject(j)
                    val col = f.getString("columnName")
                    when {
                        table == "app_state" && col == "key" -> cv.put(col, "ledger")
                        table == "app_state" && col == "json" -> cv.put(col, "{\"schema\":2,\"marker\":\"keep-me\"}")
                        f.getString("affinity") == "INTEGER" -> cv.put(col, 1L)
                        f.getString("affinity") == "REAL" -> cv.put(col, 1.0)
                        else -> cv.put(col, "v$version-$col")
                    }
                }
                assertTrue("insert into $table", db.insert(table, null, cv) != -1L)
                counts[table] = 1
            }
            val setup = s.getJSONArray("setupQueries")
            for (i in 0 until setup.length()) db.execSQL(setup.getString(i))
            db.version = version
        } finally { db.close() }
        return counts
    }
}
