package com.clubviyo.player360.core.data.sync

import com.clubviyo.player360.core.data.api.AuthApi
import com.clubviyo.player360.core.data.api.AuthInterceptor
import com.clubviyo.player360.core.data.api.LoginRequest
import com.clubviyo.player360.core.data.api.OptionSetDto
import com.clubviyo.player360.core.data.api.SyncConfigResponse
import com.clubviyo.player360.core.data.db.OutboxStatus
import java.util.UUID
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
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** Runs the app's own sync engine against the seeded local API, from login to a confirmed upload. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class RealApiSyncEngineTest {
    private val base = "http://127.0.0.1:3001"
    private val session = InMemorySessionStore()
    private val client = OkHttpClient.Builder().addInterceptor(AuthInterceptor(session)).build()
    private lateinit var app: SyncHarness

    @Before
    fun requireApi() {
        val up = runCatching {
            client.newCall(Request.Builder().url("$base/v1/auth/me").build()).execute().use { true }
        }.getOrDefault(false)
        assumeTrue("Local API is not running on port 3001", up)
        app = SyncHarness(base.toHttpUrl(), client, session)
    }

    @After
    fun tearDown() {
        if (::app.isInitialized) app.db.close()
    }

    @Test
    fun syncsFromLoginToAConfirmedUploadThenIncrementallyAndAfterAPlayerLeaves() = runBlocking {
        login()
        val run = UUID.randomUUID().toString().take(8)
        val squadId = create("/v1/squads", """{"name":"Sync $run"}""")
        val otherSquadId = create("/v1/squads", """{"name":"Other $run"}""")
        val stays = create("/v1/players", """{"firstName":"Nimal","lastName":"Perera","squadId":"$squadId"}""")
        val leaves = create("/v1/players", """{"firstName":"Kasun","lastName":"Silva","squadId":"$squadId"}""")
        val sessionId = create("/v1/training", """{"squadId":"$squadId","startsAt":"2026-12-30T08:00:00.000Z"}""")

        assertEquals(SyncRunResult.Success(0), app.engine.syncOnce())
        val optionSets = optionSetCodes()
        assertTrue(optionSets.contains("attendance_status"))
        assertEquals(setOf(stays, leaves), cachedPlayers(squadId))
        assertEquals(sessionId, app.db.sessionCacheDao().get(sessionId)?.id)

        val transactionId = app.attendance.mark(sessionId, squadId, stays, "present", "On time")
        assertEquals(SyncRunResult.Success(1), app.engine.syncOnce())
        assertEquals(OutboxStatus.APPLIED, app.db.outboxDao().get(transactionId)?.status)
        val saved = request("GET", "/v1/training/$sessionId/attendance")["items"]!!.jsonArray.map { it.jsonObject }
            .filter { it["status"]?.jsonPrimitive?.content == "present" }
        assertEquals(listOf(stays), saved.map { it.text("playerId") })

        val joins = create("/v1/players", """{"firstName":"Saman","lastName":"Dias","squadId":"$squadId"}""")
        val cursor = app.db.syncMetaDao().get(SyncEngine.KEY_CONFIG_CURSOR)
        assertEquals(SyncRunResult.Success(0), app.engine.syncOnce())
        assertTrue(app.db.syncMetaDao().get(SyncEngine.KEY_CONFIG_CURSOR)!! > cursor!!)
        assertEquals("unchanged config must survive an incremental pull", optionSets, optionSetCodes())
        assertEquals(setOf(stays, leaves, joins), cachedPlayers(squadId))

        request("PATCH", "/v1/players/$leaves", """{"firstName":"Kasun","lastName":"Silva","squadId":"$otherSquadId"}""")
        assertEquals(SyncRunResult.Success(0), app.engine.syncOnce())
        assertEquals(setOf(stays, joins), cachedPlayers(squadId))
        assertEquals(setOf(leaves), cachedPlayers(otherSquadId))
        assertFalse(app.engine.failed.value)
    }

    private suspend fun login() {
        val body = app.retrofit.create(AuthApi::class.java)
            .login(LoginRequest("clubadmin@cluberp.local", "ClubERP!club1")).body()!!
        session.saveLogin(body.accessToken, body.user, body.memberships, body.tenantId)
        app.openDatabase(body.user.id, body.tenantId!!)
    }

    private suspend fun cachedPlayers(squadId: String) =
        app.db.playerCacheDao().all().filter { it.squadId == squadId }.map { it.id }.toSet()

    private suspend fun optionSetCodes(): Set<String> {
        val config = app.json.decodeFromString<SyncConfigResponse>(app.db.configCacheDao().get("config")!!.json)
        val collection = app.json.decodeFromString<List<OptionSetDto>>(app.db.configCacheDao().get("optionSets")!!.json)
        assertEquals(config.optionSets.upserts, collection)
        return collection.map { it.code }.toSet()
    }

    private fun create(path: String, body: String) = request("POST", path, body).text("id")

    private fun request(method: String, path: String, body: String? = null): JsonObject {
        val request = Request.Builder().url(base + path)
            .method(method, body?.toRequestBody("application/json".toMediaType()))
            .build()
        client.newCall(request).execute().use { response ->
            val text = response.body?.string().orEmpty()
            assertTrue("$method $path -> ${response.code} $text", response.isSuccessful)
            return app.json.parseToJsonElement(text).jsonObject
        }
    }

    private fun JsonObject.text(key: String) = getValue(key).jsonPrimitive.content
}
