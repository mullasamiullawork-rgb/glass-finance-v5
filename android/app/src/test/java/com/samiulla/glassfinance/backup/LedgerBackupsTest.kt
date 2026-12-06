package com.samiulla.glassfinance.backup

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class LedgerBackupsTest {
    private lateinit var ctx: Context
    private var now = 1_764_000_000_000L // fixed clock

    @Before fun setUp() {
        ctx = ApplicationProvider.getApplicationContext()
        File(ctx.filesDir, "backups").deleteRecursively()
    }

    private fun backups() = LedgerBackups(ctx) { now }

    @Test fun writesHourlyAndDailySnapshots_andReadsThemBack() {
        val f = backups().writeInternal("{\"schema\":3,\"n\":1}")
        assertTrue(f.name.startsWith("auto-"))
        val items = backups().list().filter { it.source == "internal" }
        assertEquals(2, items.size) // hourly + daily
        items.forEach { assertEquals("{\"schema\":3,\"n\":1}", backups().read(it.id)) }
    }

    @Test fun sameHourOverwrites_newHourAdds() {
        backups().writeInternal("a")
        backups().writeInternal("b")
        assertEquals(1, backups().dir.listFiles()!!.count { it.name.startsWith("auto-") })
        assertEquals("b", backups().read("internal:" + backups().dir.listFiles()!!.first { it.name.startsWith("auto-") }.name))
        now += 3_600_000L
        backups().writeInternal("c")
        assertEquals(2, backups().dir.listFiles()!!.count { it.name.startsWith("auto-") })
    }

    @Test fun keepsOnlyTheNewestSnapshots() {
        repeat(40) { now += 3_600_000L; backups().writeInternal("x$it") }
        val files = backups().dir.listFiles()!!
        assertEquals(LedgerBackups.KEEP_HOURLY, files.count { it.name.startsWith("auto-") })
        assertTrue(files.count { it.name.startsWith("daily-") } <= LedgerBackups.KEEP_DAILY)
        // the newest one is the last write
        val newest = files.filter { it.name.startsWith("auto-") }.maxByOrNull { it.name }!!
        assertEquals("x39", newest.readText())
        assertFalse(files.any { it.name.endsWith(".tmp") })
    }

    @Test fun preMigrationSnapshotsAreNeverPruned() {
        backups().writePreMigration("old-format", "schema2-to-3")
        repeat(30) { now += 3_600_000L; backups().writeInternal("x$it") }
        assertEquals(1, backups().dir.listFiles()!!.count { it.name.startsWith("premigration-schema2-to-3-") })
    }

    @Test fun readRejectsPathTricks() {
        backups().writeInternal("ok")
        assertNull(backups().read("internal:../shared_prefs/autotrack.xml"))
        assertNull(backups().read("internal:nope.json"))
        assertNull(backups().read("other:1"))
    }

    @Test fun documentsCopyNeverThrows() {
        // MediaStore isn't fully available under Robolectric; the call must fail soft, never crash the save.
        backups().writeDocuments("{}")
        assertNotNull(backups().list())
    }
}
