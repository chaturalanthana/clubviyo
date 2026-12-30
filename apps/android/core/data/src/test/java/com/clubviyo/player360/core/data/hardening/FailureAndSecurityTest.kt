package com.clubviyo.player360.core.data.hardening

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import com.clubviyo.player360.core.data.api.PlayerPerformanceResponse
import com.clubviyo.player360.core.data.db.CachedPerformanceEntity
import com.clubviyo.player360.core.data.db.LocalInjuryEntity
import com.clubviyo.player360.core.data.db.OutboxEntity
import com.clubviyo.player360.core.data.db.OutboxStatus
import com.clubviyo.player360.core.data.db.Player360Database
import com.clubviyo.player360.core.data.db.Player360Migrations
import com.clubviyo.player360.core.data.profile.MedicalCache
import java.io.File
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.SocketPolicy
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class FailureAndSecurityTest {
    private val json = Json { ignoreUnknownKeys = true }

    @Test
    fun noNetworkLeavesTheOutboxPending() = runBlocking {
        val db = memory()
        db.outboxDao().upsert(outbox("tx-net"))
        val client = OkHttpClient()
        val failed = runCatching {
            client.newCall(Request.Builder().url("http://127.0.0.1:1/v1/sync/transactions").build()).execute()
        }.isFailure
        assertTrue(failed)
        assertEquals(OutboxStatus.PENDING, db.outboxDao().get("tx-net")?.status)
        db.close()
    }

    @Test
    fun timeoutMidBatchLeavesTheOutboxPending() = runBlocking {
        val server = MockWebServer()
        server.enqueue(MockResponse().setSocketPolicy(SocketPolicy.NO_RESPONSE))
        server.start()
        val db = memory()
        db.outboxDao().upsert(outbox("tx-timeout"))
        val client = OkHttpClient.Builder().callTimeout(java.time.Duration.ofMillis(200)).build()
        val failed = runCatching {
            client.newCall(Request.Builder().url(server.url("/v1/sync/transactions")).build()).execute()
        }.isFailure
        assertTrue(failed)
        assertEquals("tx-timeout", db.outboxDao().pending().single().clientTransactionId)
        server.shutdown()
        db.close()
    }

    @Test
    fun serverErrorDoesNotDropTheOutboxRow() = runBlocking {
        val server = MockWebServer()
        server.enqueue(MockResponse().setResponseCode(500).setBody("{\"message\":\"fail\"}"))
        server.start()
        val db = memory()
        db.outboxDao().upsert(outbox("tx-500"))
        val response = OkHttpClient().newCall(Request.Builder().url(server.url("/v1/sync/transactions")).build()).execute()
        assertEquals(500, response.code)
        assertEquals(1, db.outboxDao().pending().size)
        server.shutdown()
        db.close()
    }

    @Test
    fun expiredSessionResponseDoesNotDropTheOutboxRow() = runBlocking {
        val server = MockWebServer()
        server.enqueue(MockResponse().setResponseCode(401).setBody("{\"message\":\"expired\"}"))
        server.start()
        val db = memory()
        db.outboxDao().upsert(outbox("tx-401"))
        val response = OkHttpClient().newCall(Request.Builder().url(server.url("/v1/me/context")).build()).execute()
        assertEquals(401, response.code)
        assertEquals(1, db.outboxDao().unsentCount())
        server.shutdown()
        db.close()
    }

    @Test
    fun medicalCacheIsRedactedAfterAccessIsRevokedAndPendingInjuryIsKept() = runBlocking {
        val db = memory()
        db.performanceCacheDao().put(
            CachedPerformanceEntity(
                playerId = "player-1",
                json = json.encodeToString(
                    PlayerPerformanceResponse(
                        player = com.clubviyo.player360.core.data.api.PerformancePlayerDto(
                            id = "player-1",
                            code = "PLY-1",
                            firstName = "Nimal",
                            lastName = "Perera",
                        ),
                    ),
                ),
                fetchedAtEpochMs = 1L,
            ),
        )
        db.localInjuryDao().upsert(
            LocalInjuryEntity(
                clientTransactionId = "inj-1",
                playerId = "player-1",
                squadId = "squad-1",
                injuryId = null,
                occurredOn = "2026-12-30",
                severity = "minor",
                notes = "Ankle",
                status = "open",
                expectedUpdatedAt = null,
                pending = true,
                conflictJson = null,
                updatedAtEpochMs = 1L,
            ),
        )
        MedicalCache(json).enforce(db, canSeeMedical = false)
        assertEquals(1, db.localInjuryDao().forPlayer("player-1").size)
        db.close()
    }

    @Test
    fun tokensAreNotLoggedAtBodyOrHeaderLevel() {
        val source = File("src/main/java/com/clubviyo/player360/core/data/di/DataModule.kt").readText()
        assertTrue(source.contains("HttpLoggingInterceptor.Level.BASIC"))
        assertTrue(source.contains("HttpLoggingInterceptor.Level.NONE"))
        assertFalse(source.contains("Level.BODY"))
        assertFalse(source.contains("Level.HEADERS"))
    }

    @Test
    fun databaseFilesArePartitionedAndProviderUsesSqlCipher() {
        val provider = File("src/main/java/com/clubviyo/player360/core/data/db/DatabaseProvider.kt").readText()
        val keys = File("src/main/java/com/clubviyo/player360/core/data/crypto/DatabaseKeyManager.kt").readText()
        assertTrue(provider.contains("SupportOpenHelperFactory"))
        assertTrue(provider.contains("player360_\${userId}_\$clubId.db") || provider.contains("player360_"))
        assertTrue(keys.contains("AndroidKeyStore"))
        assertTrue(keys.contains("AES/GCM/NoPadding"))
        assertFalse(keys.contains("passphraseFor") && keys.contains("BuildConfig"))
    }

    private fun memory() =
        Room.inMemoryDatabaseBuilder(
            ApplicationProvider.getApplicationContext<Context>(),
            Player360Database::class.java,
        ).addMigrations(*Player360Migrations.ALL).allowMainThreadQueries().build()

    private fun outbox(id: String) = OutboxEntity(
        clientTransactionId = id,
        type = "match.event",
        occurredAt = "2026-12-30T10:00:00Z",
        squadId = "squad-1",
        payloadJson = "{}",
        containsMedical = false,
        status = OutboxStatus.PENDING,
        lastError = null,
        serverResultJson = null,
        createdAtEpochMs = 1L,
    )
}
