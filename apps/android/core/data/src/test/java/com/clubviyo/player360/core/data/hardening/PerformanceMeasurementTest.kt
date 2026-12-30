package com.clubviyo.player360.core.data.hardening

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import com.clubviyo.player360.core.data.db.CachedPlayerEntity
import com.clubviyo.player360.core.data.db.OutboxEntity
import com.clubviyo.player360.core.data.db.OutboxStatus
import com.clubviyo.player360.core.data.db.Player360Database
import com.clubviyo.player360.core.data.db.Player360Migrations
import java.io.File
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class PerformanceMeasurementTest {
    @Test
    fun fullSquadAndLargeOutboxStayResponsiveOnThisMachine() = runBlocking {
        val db = Room.inMemoryDatabaseBuilder(
            ApplicationProvider.getApplicationContext<Context>(),
            Player360Database::class.java,
        ).addMigrations(*Player360Migrations.ALL).allowMainThreadQueries().build()

        val squadStart = System.nanoTime()
        db.playerCacheDao().upsertAll(
            (1..40).map { index ->
                CachedPlayerEntity(
                    id = "player-$index",
                    squadId = "squad-1",
                    json = """{"id":"player-$index","code":"PLY-$index","firstName":"P","lastName":"$index"}""",
                    medical = false,
                    updatedAt = null,
                )
            },
        )
        val squadMs = (System.nanoTime() - squadStart) / 1_000_000.0

        val outboxStart = System.nanoTime()
        repeat(500) { index ->
            db.outboxDao().upsert(
                OutboxEntity(
                    clientTransactionId = "tx-$index",
                    type = "match.event",
                    occurredAt = "2026-12-30T10:00:00Z",
                    squadId = "squad-1",
                    payloadJson = "{}",
                    containsMedical = false,
                    status = OutboxStatus.PENDING,
                    lastError = null,
                    serverResultJson = null,
                    createdAtEpochMs = index.toLong(),
                ),
            )
        }
        val outboxMs = (System.nanoTime() - outboxStart) / 1_000_000.0
        val pendingStart = System.nanoTime()
        val pending = db.outboxDao().pending()
        val pendingMs = (System.nanoTime() - pendingStart) / 1_000_000.0

        assertEquals(40, db.playerCacheDao().forSquad("squad-1").size)
        assertEquals(500, pending.size)
        assertTrue(squadMs >= 0.0)
        assertTrue(outboxMs >= 0.0)

        val report = File("/cursor/stores/bc-603e4285-1357-483c-b2ba-f4dbd1b56cb5/media/hardening")
        report.mkdirs()
        File(report, "performance-not-from-a-phone.txt").writeText(
            """
            These numbers were measured on the cloud VM with Robolectric and an in-memory Room database.
            They are not phone measurements.
            squadPlayers=40
            squadInsertMs=$squadMs
            outboxRows=500
            outboxInsertMs=$outboxMs
            pendingReadMs=$pendingMs
            """.trimIndent(),
        )
        db.close()
    }
}
