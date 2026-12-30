package com.clubviyo.player360.core.data.sync

import com.clubviyo.player360.core.data.api.AuthApi
import com.clubviyo.player360.core.data.api.AuthInterceptor
import com.clubviyo.player360.core.data.api.LoginRequest
import com.clubviyo.player360.core.data.api.LoginResponse
import com.clubviyo.player360.core.data.db.OutboxEntity
import com.clubviyo.player360.core.data.db.OutboxStatus
import java.io.IOException
import java.time.Instant
import java.util.UUID
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * Scenario C with the app's own sync engine and the local API: a coach's corrections, the same coach
 * on two phones, and two coaches. Not calling [Phone.sync] is what "offline" means here.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class RealApiConflictTest {
    private val phones = mutableListOf<Phone>()
    private lateinit var coach: Phone
    private lateinit var other: Phone
    private lateinit var squadId: String
    private lateinit var playerId: String
    private lateinit var sessionId: String

    @Before
    fun setUp() = runBlocking {
        val up = runCatching {
            OkHttpClient().newCall(Request.Builder().url("$BASE/v1/auth/me").build()).execute().use { true }
        }.getOrDefault(false)
        assumeTrue("Local API is not running on port 3001", up)
        coach = Phone(ADMIN, ADMIN_PASSWORD)
        coach.ensureOtherCoach()
        other = Phone(OTHER, OTHER_PASSWORD)
        val run = UUID.randomUUID().toString().take(8)
        squadId = coach.create("/v1/squads", """{"name":"Conflict $run"}""")
        playerId = coach.create("/v1/players", """{"firstName":"Nimal","lastName":"Perera","squadId":"$squadId"}""")
        sessionId = coach.create("/v1/training", """{"squadId":"$squadId","startsAt":"2026-12-30T08:00:00.000Z"}""")
        coach.sync()
        other.sync()
    }

    @After
    fun tearDown() = phones.forEach { it.app.db.close() }

    @Test
    fun ownCorrectionBeforeTheFirstSyncIsSaved() = runBlocking {
        val marks = listOf(coach.mark("present"), coach.mark("absent"))
        coach.sync()
        assertEquals("absent", serverMark())
        coach.assertSent(marks)
        assertEquals("absent", coach.row().status)
    }

    @Test
    fun ownCorrectionsOfASyncedMarkAreSaved() = runBlocking {
        coach.mark("present")
        coach.sync()
        val marks = listOf(coach.mark("late"), coach.mark("absent"))
        coach.sync()
        assertEquals("absent", serverMark())
        coach.assertSent(marks)
    }

    @Test
    fun severalOwnCorrectionsInOneBatchEndOnTheLast() = runBlocking {
        val marks = listOf("present", "absent", "present", "excused", "late").map { coach.mark(it) }
        coach.sync()
        assertEquals("late", serverMark())
        coach.assertSent(marks)
    }

    @Test
    fun anotherCoachsFirstMarkIsNotReplacedByOneThatNeverSawIt() = runBlocking {
        other.mark("late")
        other.sync()
        coach.mark("present")
        coach.mark("absent")
        // The pull and the upload of one run cannot be separated, but the marks were queued before it.
        coach.sync()
        assertEquals("late", serverMark())
        coach.assertAttendanceConflict()
    }

    @Test
    fun anotherCoachsEditBetweenOwnMarksIsAConflict() = runBlocking {
        coach.mark("present")
        coach.sync()
        other.sync()
        coach.mark("absent")
        other.mark("late")
        other.sync()
        coach.mark("excused")
        coach.sync()
        assertEquals("late", serverMark())
        coach.assertAttendanceConflict()
    }

    @Test
    fun theLaterMarkWinsOnTwoPhonesOfTheSameCoach() = runBlocking {
        val second = Phone(ADMIN, ADMIN_PASSWORD).also { it.sync() }
        val earlier = coach.mark("present")
        val later = second.mark("absent")
        second.sync()
        coach.sync()
        assertEquals("absent", serverMark())
        coach.assertSent(listOf(earlier))
        second.assertSent(listOf(later))
        assertEquals("absent", coach.row().status)

        val next = coach.mark("late")
        val last = second.mark("excused")
        coach.sync()
        second.sync()
        assertEquals("excused", serverMark())
        coach.assertSent(listOf(next))
        second.assertSent(listOf(last))
    }

    @Test
    fun anotherCoachsEditStaysAConflictAfterTheSameCoachEditsOnASecondPhone() = runBlocking {
        val second = Phone(ADMIN, ADMIN_PASSWORD).also { it.sync() }
        coach.mark("present")
        other.mark("late")
        other.sync()
        second.sync()
        second.mark("absent")
        second.sync()
        assertEquals("absent", serverMark())
        coach.mark("excused")
        coach.sync()
        assertEquals("absent", serverMark())
        coach.assertAttendanceConflict()
    }

    @Test
    fun aCorrectionMadeAfterAFailedUploadStillConflictsWithAnotherCoach() = runBlocking {
        coach.mark("present")
        other.mark("late")
        other.sync()
        coach.uploads = false
        assertEquals(SyncRunResult.Retry, coach.app.engine.syncOnce())
        coach.uploads = true
        coach.mark("absent")
        coach.sync()
        assertEquals("late", serverMark())
        coach.assertAttendanceConflict()
    }

    @Test
    fun keepingMineAfterAConflictSavesIt() = runBlocking {
        other.mark("late")
        other.sync()
        coach.mark("absent")
        coach.sync()
        coach.assertAttendanceConflict()
        coach.mark("absent")
        coach.sync()
        assertEquals("absent", serverMark())
        assertNull(coach.row().conflictJson)
    }

    @Test
    fun theFirstAvailabilityFromASecondCoachIsAConflict() = runBlocking {
        val first = other.availability("injured")
        val second = coach.availability("available")
        other.sync()
        coach.sync()
        other.assertSent(listOf(first))
        assertEquals(OutboxStatus.CONFLICT, coach.status(second))
        assertEquals(listOf("injured"), serverAvailability())
        assertNotNull(coach.app.profile.snapshot(playerId).availabilityConflict)
    }

    @Test
    fun ownAvailabilityCorrectionsAreSaved() = runBlocking {
        val first = listOf("available", "injured").map { coach.availability(it) }
        coach.sync()
        coach.assertSent(first)
        assertEquals(listOf("injured"), serverAvailability())

        coach.sync()
        val second = listOf("available", "unavailable").map { coach.availability(it) }
        coach.sync()
        coach.assertSent(second)
        assertEquals(listOf("unavailable"), serverAvailability())
        assertNull(coach.app.profile.snapshot(playerId).availabilityConflict)
    }

    @Test
    fun anotherCoachsEditBetweenOwnAvailabilityEditsIsAConflict() = runBlocking {
        coach.availability("available")
        coach.sync()
        coach.sync()
        other.sync()
        val mine = listOf("unavailable", "available").map { coach.availability(it) }
        other.availability("injured")
        other.sync()
        coach.sync()
        assertEquals(listOf("injured"), serverAvailability())
        assertEquals(OutboxStatus.CONFLICT, coach.status(mine.last()))
    }

    @Test
    fun aNewAvailabilityEntryFromTheClubOfficeIsNotHiddenByAnOfflineEdit() = runBlocking {
        other.availability("available")
        other.sync()
        other.sync()
        val mine = other.availability("unavailable")
        val today = other.app.db.localAvailabilityDao().get(playerId)!!.effectiveOn
        coach.request("PUT", "/v1/players/$playerId/availability", """{"status":"injured","effectiveOn":"$today"}""")
        other.sync()
        assertEquals("injured", serverAvailability().first())
        assertEquals(OutboxStatus.CONFLICT, other.status(mine))
    }

    @Test
    fun anotherCoachsLaterAvailabilityIsShownBeforeTheNextEdit() = runBlocking {
        coach.availability("available")
        coach.sync()
        other.sync()
        other.availability("injured")
        other.sync()
        coach.sync()
        assertEquals("injured", coach.app.profile.snapshot(playerId).availability.first().status)
    }

    @Test
    fun ownInjuryCorrectionsAreSavedAndAnotherCoachsAreNotReplaced() = runBlocking {
        coach.app.profile.recordInjury(playerId, "minor", null)
        coach.sync()
        coach.sync()
        other.sync()
        val injuryId = serverInjuries().single().text("id")

        val own = listOf("moderate", "severe").map { coach.app.profile.recordInjury(playerId, it, null, injuryId) }
        coach.sync()
        coach.assertSent(own)
        assertEquals("severe", serverInjuries().single().text("severity"))

        val late = other.app.profile.recordInjury(playerId, "minor", null, injuryId)
        other.sync()
        assertEquals(OutboxStatus.CONFLICT, other.status(late))
        assertEquals("severe", serverInjuries().single().text("severity"))
    }

    @Test
    fun newInjuriesFromTwoCoachesAreBothKept() = runBlocking {
        val mine = coach.app.profile.recordInjury(playerId, "minor", null)
        val theirs = other.app.profile.recordInjury(playerId, "severe", null)
        coach.sync()
        other.sync()
        coach.assertSent(listOf(mine))
        other.assertSent(listOf(theirs))
        assertEquals(setOf("minor", "severe"), serverInjuries().map { it.text("severity") }.toSet())
    }

    /** The payloads are the literal JSON that versions up to eaf4f01 left in the outbox. */
    @Test
    fun recordingsQueuedByTheVersionBeforeTheseRulesStillSync() = runBlocking {
        fun mark(status: String) = """{"sessionId":"$sessionId","playerId":"$playerId","status":"$status"}"""
        fun availability(status: String) = """{"playerId":"$playerId","status":"$status","effectiveOn":"2026-12-30"}"""
        val marks = listOf("present", "absent").map { coach.queue("attendance.upsert", mark(it)) }
        val mine = coach.queue("availability.upsert", availability("unavailable"))
        val theirs = other.queue("availability.upsert", availability("injured"))
        other.sync()
        coach.sync()

        coach.assertSent(marks)
        assertEquals("absent", serverMark())
        other.assertSent(listOf(theirs))
        assertEquals(OutboxStatus.CONFLICT, coach.status(mine))
        assertEquals(listOf("injured"), serverAvailability())
    }

    private fun serverMark(): String =
        coach.request("GET", "/v1/training/$sessionId/attendance")["items"]!!.jsonArray
            .map { it.jsonObject }.single { it.text("playerId") == playerId }.text("status")

    /** Newest first. */
    private fun serverAvailability(): List<String> = performance("availability").map { it.text("status") }

    private fun serverInjuries(): List<JsonObject> = performance("injuries")

    private fun performance(list: String) =
        coach.request("GET", "/v1/players/$playerId/performance")[list]!!.jsonArray.map { it.jsonObject }

    private inner class Phone(email: String, password: String) {
        @Volatile var uploads = true
        private val session = InMemorySessionStore()
        private val client = OkHttpClient.Builder()
            .addInterceptor(AuthInterceptor(session))
            .addInterceptor { chain ->
                if (!uploads && chain.request().url.encodedPath.endsWith("/sync/transactions")) throw IOException("offline")
                chain.proceed(chain.request())
            }
            .build()
        val app = SyncHarness(BASE.toHttpUrl(), client, session)

        init {
            phones += this
            val login = logins.getOrPut(email) {
                runBlocking { app.retrofit.create(AuthApi::class.java).login(LoginRequest(email, password)).body()!! }
            }
            session.saveLogin(login.accessToken, login.user, login.memberships, login.tenantId)
            app.openDatabase(login.user.id, login.tenantId!!)
        }

        suspend fun sync() = assertTrue(app.engine.syncOnce() is SyncRunResult.Success)

        suspend fun mark(status: String) = app.attendance.mark(sessionId, squadId, playerId, status, null).also { tick() }

        suspend fun availability(status: String) = app.profile.recordAvailability(playerId, status, null).also { tick() }

        suspend fun queue(type: String, payload: String): String {
            val id = UUID.randomUUID().toString()
            app.db.outboxDao().upsert(
                OutboxEntity(
                    clientTransactionId = id,
                    type = type,
                    occurredAt = Instant.now().toString(),
                    squadId = squadId,
                    payloadJson = payload,
                    containsMedical = false,
                    status = OutboxStatus.PENDING,
                    lastError = null,
                    serverResultJson = null,
                    createdAtEpochMs = System.currentTimeMillis(),
                ),
            )
            tick()
            return id
        }

        suspend fun row() = app.attendance.observeRows(sessionId, squadId).first().single { it.player.id == playerId }

        suspend fun status(transactionId: String) = app.db.outboxDao().get(transactionId)?.status

        suspend fun assertSent(transactionIds: List<String>) {
            assertEquals(transactionIds.map { OutboxStatus.APPLIED }, transactionIds.map { status(it) })
        }

        suspend fun assertAttendanceConflict() {
            val row = row()
            assertNotNull(row.conflictJson)
            assertTrue("the coach's own mark stays on the phone", row.status != row.serverStatus)
            assertEquals(serverMark(), row.serverStatus)
        }

        suspend fun ensureOtherCoach() {
            if (OTHER in logins) return
            val login = app.retrofit.create(AuthApi::class.java).login(LoginRequest(OTHER, OTHER_PASSWORD))
            if (login.isSuccessful) return
            request(
                "POST",
                "/v1/users",
                """{"email":"$OTHER","displayName":"Live test coach","password":"$OTHER_PASSWORD","roleKey":"admin"}""",
            )
        }

        fun create(path: String, body: String) = request("POST", path, body).text("id")

        fun request(method: String, path: String, body: String? = null): JsonObject {
            val request = Request.Builder().url(BASE + path)
                .method(method, body?.toRequestBody("application/json".toMediaType()))
                .build()
            client.newCall(request).execute().use { response ->
                val text = response.body?.string().orEmpty()
                assertTrue("$method $path -> ${response.code} $text", response.isSuccessful)
                return app.json.parseToJsonElement(text).jsonObject
            }
        }

        /** Two taps are never in the same millisecond, and the outbox orders by it. */
        private fun tick() = Thread.sleep(2)
    }

    private fun JsonObject.text(key: String) = getValue(key).jsonPrimitive.content

    private companion object {
        const val BASE = "http://127.0.0.1:3001"
        const val ADMIN = "clubadmin@cluberp.local"
        const val ADMIN_PASSWORD = "ClubERP!club1"
        const val OTHER = "live-test-coach@cluberp.local"
        const val OTHER_PASSWORD = "ClubERP!club2"
        val logins = mutableMapOf<String, LoginResponse>()
    }
}
