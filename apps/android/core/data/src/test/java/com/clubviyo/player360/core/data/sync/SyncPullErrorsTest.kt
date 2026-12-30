package com.clubviyo.player360.core.data.sync

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import androidx.work.WorkManager
import com.clubviyo.player360.core.data.api.AuthApi
import com.clubviyo.player360.core.data.api.AuthInterceptor
import com.clubviyo.player360.core.data.api.MeContextResponse
import com.clubviyo.player360.core.data.api.TokenAuthenticator
import com.clubviyo.player360.core.data.api.UserDto
import com.clubviyo.player360.core.data.db.CachedPerformanceEntity
import com.clubviyo.player360.core.data.db.LocalAttendanceEntity
import com.clubviyo.player360.core.data.db.OutboxEntity
import com.clubviyo.player360.core.data.db.OutboxStatus
import java.time.Duration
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
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowSystemClock

/** What a sync does when the server refuses or fails a request. Uses the app's real sign-in refresh. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SyncPullErrorsTest {
    private val server = MockWebServer()
    private val session = InMemorySessionStore()
    private val replies = java.util.concurrent.ConcurrentHashMap<String, () -> MockResponse>()
    private val requests = java.util.Collections.synchronizedList(mutableListOf<String>())
    private lateinit var authApi: AuthApi
    private lateinit var app: SyncHarness

    @Before
    fun setUp() {
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val path = request.requestUrl!!.encodedPath
                requests += path
                replies[path]?.let { return it() }
                return when (path) {
                    CONTEXT -> context("one", "two")
                    CONFIG -> MockResponse().setBody("""{"serverTime":"now"}""")
                    SQUAD_ONE -> squad("one")
                    SQUAD_TWO -> squad("two")
                    UPLOAD -> {
                        val ids = Regex("\"clientTransactionId\":\"([^\"]+)\"").findAll(request.body.readUtf8())
                        MockResponse().setBody(
                            ids.joinToString(",", """{"results":[""", "]}") {
                                """{"clientTransactionId":"${it.groupValues[1]}","status":"applied"}"""
                            },
                        )
                    }
                    else -> error(404, "NOT_FOUND")
                }
            }
        }
        server.start()
        session.saveLogin("old-token", UserDto("user", "coach@club.local", "Coach"), emptyList(), "club")
        val client = OkHttpClient.Builder()
            .addInterceptor(AuthInterceptor(session))
            .authenticator(TokenAuthenticator(session) { authApi })
            .build()
        app = SyncHarness(server.url("/"), client, session)
        authApi = app.retrofit.create(AuthApi::class.java)
        app.openDatabase("user", "club")
    }

    @After
    fun tearDown() {
        server.shutdown()
        app.db.close()
    }

    @Test
    fun aServerErrorOnTheConfigPullIsNotASuccessAndRecordingsAreStillSent() = runBlocking {
        queueMark("tx-1", "one")
        replies[CONFIG] = { error(500, "INTERNAL") }
        assertEquals(SyncRunResult.ServerError, app.engine.syncOnce())
        assertEquals(OutboxStatus.APPLIED, status("tx-1"))
        assertEquals("The squads are still pulled", listOf("p-one", "p-two"), players())
        assertNull("The first failure is quiet", app.engine.problem.value)
        assertTrue("A retry is scheduled", retryScheduled())
    }

    @Test
    fun theCoachIsToldWhenServerErrorsContinueAndTheMessageClearsAfterASuccess() = runBlocking {
        replies[SQUAD_ONE] = { error(503, "INTERNAL") }
        repeat(5) { assertEquals(SyncRunResult.ServerError, app.engine.syncOnce()) }
        assertNull("Several screens syncing at once are one failure", app.engine.problem.value)

        ShadowSystemClock.advanceBy(Duration.ofSeconds(61))
        app.engine.syncOnce()
        assertEquals(SyncProblem.SERVER_ERROR, app.engine.problem.value)

        replies.clear()
        assertEquals(SyncRunResult.Success(0), app.engine.syncOnce())
        assertNull(app.engine.problem.value)

        replies[SQUAD_ONE] = { error(503, "INTERNAL") }
        app.engine.syncOnce()
        assertNull("A success starts the wait again", app.engine.problem.value)
    }

    @Test
    fun aFailedPullDoesNotClearAnEarlierProblem() = runBlocking {
        replies[CONFIG] = { MockResponse().setBody("not json") }
        assertEquals(SyncRunResult.Failed, app.engine.syncOnce())
        replies[CONFIG] = { error(500, "INTERNAL") }
        app.engine.syncOnce()
        assertEquals(SyncProblem.FAILED, app.engine.problem.value)
    }

    @Test
    fun aRefusedConfigPullIsShownAtOnceAndRecordingsAreStillSent() = runBlocking {
        queueMark("tx-1", "one")
        replies[CONFIG] = { error(403, "TENANT_CONTEXT_INVALID") }
        assertEquals(SyncRunResult.Failed, app.engine.syncOnce())
        assertEquals(SyncProblem.FAILED, app.engine.problem.value)
        assertEquals(OutboxStatus.APPLIED, status("tx-1"))
    }

    @Test
    fun anExpiredSignInAsksToSignInAgainAndKeepsRecordings() = runBlocking {
        queueMark("tx-1", "one")
        listOf(CONFIG, UPLOAD).forEach { path -> replies[path] = { error(401, "UNAUTHENTICATED") } }
        replies[REFRESH] = { error(401, "UNAUTHENTICATED") }
        assertEquals(SyncRunResult.SignInExpired, app.engine.syncOnce())
        assertEquals(SyncProblem.SIGN_IN_EXPIRED, app.engine.problem.value)
        assertEquals(OutboxStatus.PENDING, status("tx-1"))
        assertFalse("An upload cannot work without a sign-in", UPLOAD in requests)

        app.engine.clearProblem()
        replies.clear()
        assertEquals(SyncRunResult.Success(1), app.engine.syncOnce())
        assertEquals(OutboxStatus.APPLIED, status("tx-1"))
    }

    @Test
    fun anExpiredAccessTokenIsRefreshedWithoutTellingTheCoach() = runBlocking {
        var calls = 0
        replies[CONFIG] = {
            if (calls++ == 0) error(401, "UNAUTHENTICATED") else MockResponse().setBody("""{"serverTime":"now"}""")
        }
        replies[REFRESH] = { MockResponse().setBody("""{"accessToken":"new-token"}""") }
        assertEquals(SyncRunResult.Success(0), app.engine.syncOnce())
        assertEquals("new-token", session.snapshot().accessToken)
        assertNull(app.engine.problem.value)
    }

    @Test
    fun aRefreshThatCannotReachTheServerIsNotAnExpiredSignIn() = runBlocking {
        queueMark("tx-1", "one")
        listOf(CONTEXT, UPLOAD).forEach { path -> replies[path] = { error(401, "UNAUTHENTICATED") } }
        replies[REFRESH] = { MockResponse().setSocketPolicy(SocketPolicy.DISCONNECT_AFTER_REQUEST) }
        assertEquals(SyncRunResult.Retry, app.engine.syncOnce())
        replies[REFRESH] = { error(503, "INTERNAL") }
        assertEquals(SyncRunResult.ServerError, app.engine.syncOnce())
        assertNull(app.engine.problem.value)
        assertEquals(OutboxStatus.PENDING, status("tx-1"))
    }

    @Test
    fun aSquadTheCoachLostDuringTheSyncIsRemovedWithoutAFailure() = runBlocking {
        syncThenLeaveWorkInSquadOne()
        replies[SQUAD_ONE] = { error(404, "NOT_FOUND") }
        replies[UPLOAD] = {
            MockResponse().setBody(
                """{"results":[{"clientTransactionId":"tx-1","status":"rejected","error":{"code":"NOT_FOUND","message":"Squad not found."}}]}""",
            )
        }
        assertEquals(SyncRunResult.Success(1), app.engine.syncOnce())
        assertSquadOneRemoved()
        assertEquals("The refused recording is kept", OutboxStatus.REJECTED, status("tx-1"))
        assertEquals(1, app.db.outboxDao().unsentCount())
    }

    @Test
    fun aSquadMissingFromTheContextIsRemovedAndItsUnsentRecordingIsKept() = runBlocking {
        syncThenLeaveWorkInSquadOne()
        replies[CONTEXT] = { context("two") }
        replies[UPLOAD] = { error(500, "INTERNAL") }
        assertEquals(SyncRunResult.ServerError, app.engine.syncOnce())
        assertSquadOneRemoved()
        assertEquals(OutboxStatus.PENDING, status("tx-1"))
    }

    @Test
    fun aSquadThatComesBackIsPulledInFull() = runBlocking {
        replies[SQUAD_ONE] = { error(404, "NOT_FOUND") }
        app.engine.syncOnce()
        assertEquals(listOf("p-two"), players())
        replies.clear()
        assertEquals(SyncRunResult.Success(0), app.engine.syncOnce())
        assertEquals(listOf("p-one", "p-two"), players())
    }

    @Test
    fun aForbiddenPageFromAProxyDoesNotRemoveTheSquad() = runBlocking {
        app.engine.syncOnce()
        replies[SQUAD_ONE] = { MockResponse().setResponseCode(403).setBody("<html>Blocked</html>") }
        assertEquals(SyncRunResult.Failed, app.engine.syncOnce())
        assertEquals(listOf("p-one", "p-two"), players())
    }

    @Test
    fun aFailedPullAfterAnUploadIsNotASuccess() = runBlocking {
        queueMark("tx-1", "one")
        var pulls = 0
        replies[SQUAD_ONE] = { if (pulls++ == 0) squad("one") else error(500, "INTERNAL") }
        assertEquals(SyncRunResult.ServerError, app.engine.syncOnce())
        assertEquals(2, pulls)
        assertEquals(OutboxStatus.APPLIED, status("tx-1"))
        assertEquals(SyncRunResult.ServerError, app.engine.syncOnce())
        assertEquals("The mark is not sent again", 1, requests.count { it == UPLOAD })
    }

    @Test
    fun aRefusedUploadIsShownAndKeepsRecordings() = runBlocking {
        queueMark("tx-1", "one")
        replies[UPLOAD] = { error(400, "VALIDATION_FAILED") }
        assertEquals(SyncRunResult.Failed, app.engine.syncOnce())
        assertEquals(SyncProblem.FAILED, app.engine.problem.value)
        assertEquals(OutboxStatus.PENDING, status("tx-1"))
    }

    private suspend fun syncThenLeaveWorkInSquadOne() {
        assertEquals(SyncRunResult.Success(0), app.engine.syncOnce())
        listOf("p-one", "p-two").forEach { app.db.performanceCacheDao().put(CachedPerformanceEntity(it, "{}", 1L)) }
        queueMark("tx-1", "one")
        listOf("p-one" to true, "p-old" to false).forEach { (player, pending) ->
            app.db.localAttendanceDao().upsert(
                LocalAttendanceEntity("session", player, "one", "late", null, "local-$player", pending, null, 1L),
            )
        }
    }

    private suspend fun assertSquadOneRemoved() {
        assertNull(app.engine.problem.value)
        assertEquals(listOf("p-two"), players())
        assertNull(app.db.configCacheDao().get("squad:one:fixtures"))
        assertNotNull(app.db.configCacheDao().get("squad:two:fixtures"))
        assertNull(app.db.performanceCacheDao().get("p-one"))
        assertNotNull(app.db.performanceCacheDao().get("p-two"))
        val context = app.json.decodeFromString<MeContextResponse>(app.db.contextDao().get()!!.json)
        assertEquals(listOf("two"), context.squads.map { it.id })
        assertEquals(listOf("p-one"), app.db.localAttendanceDao().forSession("session").map { it.playerId })
    }

    private suspend fun players() = app.db.playerCacheDao().all().map { it.id }.sorted()

    private suspend fun status(id: String) = app.db.outboxDao().get(id)?.status

    private fun retryScheduled(): Boolean {
        val context = ApplicationProvider.getApplicationContext<Context>()
        return WorkManager.getInstance(context).getWorkInfosForUniqueWork(SyncScheduler.UNIQUE_NOW).get().isNotEmpty()
    }

    private suspend fun queueMark(id: String, squadId: String) = app.db.outboxDao().upsert(
        OutboxEntity(
            clientTransactionId = id,
            type = "attendance.upsert",
            occurredAt = "2026-12-30T08:05:00.000Z",
            squadId = squadId,
            payloadJson = """{"sessionId":"session","playerId":"p-$squadId","status":"late"}""",
            containsMedical = false,
            status = OutboxStatus.PENDING,
            lastError = null,
            serverResultJson = null,
            createdAtEpochMs = 1L,
        ),
    )

    private fun error(status: Int, code: String) = MockResponse().setResponseCode(status)
        .setBody("""{"code":"$code","message":"Refused.","correlationId":"c"}""")

    private fun context(vararg squads: String) = MockResponse().setBody(
        """{"user":{"id":"user","email":"coach@club.local","displayName":"Coach"},
            "club":{"id":"club","name":"Club","timezone":"Asia/Colombo"},
            "membership":{"roleId":"role","roleKey":"coach","permissions":["training.view","training.edit"]},
            "squads":[${squads.joinToString(",") { """{"id":"$it","code":"$it","name":"$it"}""" }}],"serverTime":"now"}""",
    )

    private fun squad(id: String) = MockResponse().setBody(
        """{"squadId":"$id","serverTime":"now","players":{"ids":["p-$id"],"upserts":[
            {"id":"p-$id","code":"PLY","firstName":"Nimal","lastName":"Perera","squadId":"$id"}]}}""",
    )

    private companion object {
        const val CONTEXT = "/v1/me/context"
        const val CONFIG = "/v1/sync/config"
        const val SQUAD_ONE = "/v1/sync/squads/one"
        const val SQUAD_TWO = "/v1/sync/squads/two"
        const val UPLOAD = "/v1/sync/transactions"
        const val REFRESH = "/v1/auth/refresh"
    }
}
