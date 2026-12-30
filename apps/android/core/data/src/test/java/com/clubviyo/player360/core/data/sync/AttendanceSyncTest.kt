package com.clubviyo.player360.core.data.sync

import com.clubviyo.player360.core.data.api.AttendanceSyncDto
import com.clubviyo.player360.core.data.api.ClubDto
import com.clubviyo.player360.core.data.api.IdListDelta
import com.clubviyo.player360.core.data.api.MeContextResponse
import com.clubviyo.player360.core.data.api.MembershipContextDto
import com.clubviyo.player360.core.data.api.OptionItemDto
import com.clubviyo.player360.core.data.api.OptionSetDto
import com.clubviyo.player360.core.data.api.PlayerSyncDto
import com.clubviyo.player360.core.data.api.SquadSummaryDto
import com.clubviyo.player360.core.data.api.SyncConfigResponse
import com.clubviyo.player360.core.data.api.SyncSquadResponse
import com.clubviyo.player360.core.data.api.SyncTransactionsRequest
import com.clubviyo.player360.core.data.api.SyncTransactionsResponse
import com.clubviyo.player360.core.data.api.TrainingSessionSyncDto
import com.clubviyo.player360.core.data.api.TransactionResultDto
import com.clubviyo.player360.core.data.api.UserDto
import com.clubviyo.player360.core.data.db.CachedConfigEntity
import com.clubviyo.player360.core.data.db.SyncMetaEntity
import com.clubviyo.player360.core.data.feature.ATTENDANCE_STATUS_SET
import com.clubviyo.player360.core.data.feature.AttendanceCounts
import com.clubviyo.player360.core.data.feature.UnconfirmedCount
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import okhttp3.mockwebserver.SocketPolicy
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** Runs the real sync engine and attendance repository against an in-process club server. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class AttendanceSyncTest {
    private val club = FakeClub()
    private val server = MockWebServer()
    private lateinit var app: SyncHarness
    private val json get() = app.json
    private val db get() = app.db
    private val engine get() = app.engine
    private val attendance get() = app.attendance

    @Before
    fun setUp() {
        server.dispatcher = club
        server.start()
        val session = InMemorySessionStore()
        session.saveLogin("token", UserDto(USER, "coach@club.local", "Coach"), emptyList(), CLUB)
        app = SyncHarness(server.url("/"), OkHttpClient(), session)
        app.openDatabase(USER, CLUB)
    }

    @After
    fun tearDown() {
        server.shutdown()
        db.close()
    }

    @Test
    fun scenarioALateMarkedOfflineCountsBeforeAndAfterSync() = runBlocking {
        engine.syncOnce()
        club.online = false
        attendance.mark(SESSION, SQUAD, "p1", "late", null)
        attendance.mark(SESSION, SQUAD, "p2", "absent", null)
        assertEquals(SyncRunResult.Retry, engine.syncOnce())
        assertEquals(UnconfirmedCount(serverValue = 0, pendingDelta = 1), attended())

        club.online = true
        assertEquals(SyncRunResult.Success(2), engine.syncOnce())
        assertEquals(mapOf("p1" to "late", "p2" to "absent"), club.marks)
        assertEquals(UnconfirmedCount(serverValue = 1, pendingDelta = 0), attended())
        assertEquals(0, db.outboxDao().unsentCount())

        assertEquals(SyncRunResult.Success(0), engine.syncOnce())
        assertEquals(1, club.batches)
    }

    @Test
    fun turningLateOffInTheClubChangesTheCountAfterTheNextSync() = runBlocking {
        club.marks["p1"] = "late"
        engine.syncOnce()
        assertEquals(1, attended().displayed)
        club.setLateCounts(false)
        engine.syncOnce()
        assertEquals(0, attended().displayed)
    }

    @Test
    fun anotherCoachsLaterMarkReplacesASyncedLocalMark() = runBlocking {
        engine.syncOnce()
        attendance.mark(SESSION, SQUAD, "p1", "late", null)
        engine.syncOnce()
        club.marks["p1"] = "absent"
        engine.syncOnce()
        assertEquals("absent", rows().single { it.player.id == "p1" }.status)
        assertEquals(0, attended().displayed)
    }

    @Test
    fun aConfigCachedByAnOlderAppIsPulledInFull() = runBlocking {
        club.setLateCounts(false)
        val old = club.config(null).let { config ->
            val set = config.optionSets.upserts.single()
            config.copy(
                optionSets = config.optionSets.copy(
                    upserts = listOf(set.copy(items = set.items.map { it.copy(countsTowardAttendance = null) })),
                ),
            )
        }
        db.configCacheDao().put(CachedConfigEntity("config", json.encodeToString(old), "[]"))
        db.syncMetaDao().put(SyncMetaEntity(SyncEngine.KEY_CONFIG_CURSOR, old.serverTime))
        club.marks["p1"] = "late"

        engine.syncOnce()
        assertFalse(attendance.observeStatusRule().first().counts("late"))
        assertEquals(0, attended().displayed)
        engine.syncOnce()
        assertEquals(listOf(false, true), club.configPullsWithCursor)
        assertTrue(attendance.observeStatusRule().first().counts("present"))
    }

    private suspend fun rows() = attendance.observeRows(SESSION, SQUAD).first()

    private suspend fun attended() = AttendanceCounts.attended(rows(), attendance.observeStatusRule().first())

    private inner class FakeClub : Dispatcher() {
        @Volatile var online = true
        val marks = java.util.concurrent.ConcurrentHashMap<String, String>()
        val configPullsWithCursor = java.util.Collections.synchronizedList(mutableListOf<Boolean>())
        @Volatile var batches = 0
        @Volatile private var lateCounts = true
        @Volatile private var configVersion = 1

        fun setLateCounts(counts: Boolean) {
            lateCounts = counts
            configVersion += 1
        }

        fun config(since: String?): SyncConfigResponse {
            val set = OptionSetDto(
                id = "set",
                code = ATTENDANCE_STATUS_SET,
                name = "Attendance",
                items = listOf(
                    OptionItemDto("i1", "present", "Present", countsTowardAttendance = true),
                    OptionItemDto("i2", "late", "Late", countsTowardAttendance = lateCounts),
                    OptionItemDto("i3", "absent", "Absent", countsTowardAttendance = false),
                ),
            )
            return SyncConfigResponse(
                serverTime = "v$configVersion",
                optionSets = IdListDelta(if (since == "v$configVersion") emptyList() else listOf(set), listOf("set")),
            )
        }

        override fun dispatch(request: RecordedRequest): MockResponse {
            if (!online) return MockResponse().setSocketPolicy(SocketPolicy.DISCONNECT_AFTER_REQUEST)
            val url = request.requestUrl!!
            return when (url.encodedPath) {
                "/v1/me/context" -> reply(context())
                "/v1/sync/config" -> {
                    val since = url.queryParameter("since")
                    configPullsWithCursor += since != null
                    reply(config(since))
                }
                "/v1/sync/squads/$SQUAD" -> reply(squad())
                "/v1/sync/transactions" -> reply(accept(json.decodeFromString(request.body.readUtf8())))
                else -> MockResponse().setResponseCode(404)
            }
        }

        private fun accept(body: SyncTransactionsRequest): SyncTransactionsResponse {
            batches += 1
            return SyncTransactionsResponse(
                body.transactions.map { tx ->
                    marks[tx.payload.getValue("playerId").jsonPrimitive.content] =
                        tx.payload.getValue("status").jsonPrimitive.content
                    TransactionResultDto(tx.clientTransactionId, "applied")
                },
            )
        }

        private fun context() = MeContextResponse(
            user = UserDto(USER, "coach@club.local", "Coach"),
            club = ClubDto(CLUB, "Club", "Asia/Colombo"),
            membership = MembershipContextDto("role", "coach", listOf("training.view", "training.edit")),
            squads = listOf(SquadSummaryDto(SQUAD, "SQD-1", "Senior")),
            serverTime = "now",
        )

        private fun squad(): SyncSquadResponse {
            val players = listOf("p1", "p2").map { PlayerSyncDto(it, it, it, "Perera", squadId = SQUAD) }
            val rows = marks.map { (player, status) -> AttendanceSyncDto("a-$player", SESSION, player, status, updatedAt = "now") }
            return SyncSquadResponse(
                squadId = SQUAD,
                serverTime = "now",
                players = IdListDelta(players, players.map { it.id }),
                trainingSessions = IdListDelta(
                    listOf(TrainingSessionSyncDto(SESSION, SQUAD, startsAt = "2026-12-30T08:00:00.000Z")),
                    listOf(SESSION),
                ),
                attendance = IdListDelta(rows, rows.map { it.id }),
            )
        }

        private inline fun <reified T> reply(body: T) = MockResponse().setBody(json.encodeToString(body))
    }

    private companion object {
        const val USER = "user"
        const val CLUB = "club"
        const val SQUAD = "squad"
        const val SESSION = "session"
    }
}
