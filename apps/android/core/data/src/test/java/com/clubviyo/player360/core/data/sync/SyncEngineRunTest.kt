package com.clubviyo.player360.core.data.sync

import com.clubviyo.player360.core.data.api.UserDto
import com.clubviyo.player360.core.data.db.OutboxEntity
import com.clubviyo.player360.core.data.db.OutboxStatus
import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import okhttp3.mockwebserver.SocketPolicy
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLog

/** Runs whole syncs without the local API, so a broken sync fails the build on any machine. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SyncEngineRunTest {
    private val server = MockWebServer()
    private lateinit var app: SyncHarness

    @Volatile private var configReply = MockResponse().setBody(CONFIG)

    @Before
    fun setUp() {
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse = when (request.requestUrl!!.encodedPath) {
                "/v1/me/context" -> MockResponse().setBody(CONTEXT)
                "/v1/sync/config" -> configReply
                "/v1/sync/squads/squad" -> MockResponse().setBody(SQUAD)
                "/v1/sync/transactions" -> {
                    val id = Regex("\"clientTransactionId\":\"([^\"]+)\"").find(request.body.readUtf8())!!.groupValues[1]
                    MockResponse().setBody("""{"results":[{"clientTransactionId":"$id","status":"applied"}]}""")
                }
                else -> MockResponse().setResponseCode(404)
            }
        }
        server.start()
        val session = InMemorySessionStore()
        session.saveLogin("token", UserDto("user", "coach@club.local", "Coach"), emptyList(), "club")
        app = SyncHarness(server.url("/"), OkHttpClient(), session)
        app.openDatabase("user", "club")
    }

    @After
    fun tearDown() {
        server.shutdown()
        app.db.close()
    }

    @Test
    fun pullsConfigAndSquadThenUploadsTheOutbox() = runBlocking {
        val id = queueMark()
        assertEquals(SyncRunResult.Success(1), app.engine.syncOnce())
        assertTrue(app.db.configCacheDao().get("optionSets")!!.json.contains("attendance_status"))
        assertTrue(app.db.configCacheDao().get("squad:squad:availability")!!.json.contains("av1"))
        assertEquals("p1", app.db.playerCacheDao().all().single().id)
        assertEquals(OutboxStatus.APPLIED, app.db.outboxDao().get(id)?.status)
    }

    @Test
    fun anUnexpectedFailureIsReportedWithoutPersonalDataAndClearsAfterASuccessfulRun() = runBlocking {
        val id = queueMark()
        configReply = MockResponse().setBody("""{"serverTime":"now","sports":"Nimal Perera"}""")
        assertEquals(SyncRunResult.Failed, app.engine.syncOnce())
        assertEquals(SyncProblem.FAILED, app.engine.problem.value)
        assertEquals(OutboxStatus.APPLIED, app.db.outboxDao().get(id)?.status)
        val logged = ShadowLog.getLogsForTag("Player360Sync").single()
        assertTrue(logged.msg, logged.msg.contains("Exception"))
        assertFalse(logged.msg, logged.msg.contains("Nimal"))
        assertEquals(null, logged.throwable)

        configReply = MockResponse().setBody(CONFIG)
        assertEquals(SyncRunResult.Success(0), app.engine.syncOnce())
        assertNull(app.engine.problem.value)
    }

    @Test
    fun aDroppedConnectionIsRetriedAndNotReportedAsAFailure() = runBlocking {
        val id = queueMark()
        configReply = MockResponse().setSocketPolicy(SocketPolicy.DISCONNECT_AFTER_REQUEST)
        assertEquals(SyncRunResult.Retry, app.engine.syncOnce())
        assertNull(app.engine.problem.value)
        assertEquals(OutboxStatus.APPLIED, app.db.outboxDao().get(id)?.status)
    }

    private suspend fun queueMark(): String {
        val id = "tx-1"
        app.db.outboxDao().upsert(
            OutboxEntity(
                clientTransactionId = id,
                type = "attendance.upsert",
                occurredAt = "2026-12-30T08:05:00.000Z",
                squadId = "squad",
                payloadJson = """{"sessionId":"s1","playerId":"p1","status":"present"}""",
                containsMedical = false,
                status = OutboxStatus.PENDING,
                lastError = null,
                serverResultJson = null,
                createdAtEpochMs = 1L,
            ),
        )
        return id
    }

    private companion object {
        const val CONTEXT = """{"user":{"id":"user","email":"coach@club.local","displayName":"Coach"},
            "club":{"id":"club","name":"Club","timezone":"Asia/Colombo"},
            "membership":{"roleId":"role","roleKey":"coach","permissions":["training.view","training.edit"]},
            "squads":[{"id":"squad","code":"SQD-1","name":"Senior"}],"serverTime":"now"}"""
        const val CONFIG = """{"serverTime":"now","optionSets":{"ids":["set"],"upserts":[{"id":"set",
            "code":"attendance_status","name":"Attendance","items":[]}]}}"""
        const val SQUAD = """{"squadId":"squad","serverTime":"now",
            "players":{"ids":["p1"],"upserts":[{"id":"p1","code":"PLY-1","firstName":"Nimal","lastName":"Perera","squadId":"squad"}]},
            "availability":{"ids":["av1"],"upserts":[{"id":"av1","playerId":"p1","status":"available","effectiveOn":"2026-12-30"}]}}"""
    }
}
