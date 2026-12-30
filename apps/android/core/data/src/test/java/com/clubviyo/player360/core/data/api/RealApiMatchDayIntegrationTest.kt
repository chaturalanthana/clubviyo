package com.clubviyo.player360.core.data.api

import java.util.UUID
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Test

class RealApiMatchDayIntegrationTest {
    private val json = Json { ignoreUnknownKeys = true }
    private val client = OkHttpClient()
    private val base = "http://127.0.0.1:3001"

    @Before
    fun requireApi() {
        val up = runCatching {
            client.newCall(Request.Builder().url("$base/v1/auth/me").build()).execute().use { true }
        }.getOrDefault(false)
        assumeTrue("Local API is not running on port 3001", up)
    }

    @Test
    fun offlineReplayUndoTwoRecordersAndUnassignedRefusal() {
        val admin = login("clubadmin@cluberp.local", "ClubERP!club1")
        val context = get(admin, "/v1/me/context")
        val squadId = context["squads"]!!.jsonArray.first().jsonObject["id"]!!.jsonPrimitive.content
        val players = get(admin, "/v1/sync/squads/$squadId")["players"]!!.jsonObject["upserts"]!!.jsonArray
        val playerId = players.first().jsonObject["id"]!!.jsonPrimitive.content

        val suffix = UUID.randomUUID().toString().take(8)
        val recorderA = createRecorder(admin, "rec-a-$suffix@cluberp.local", "Recorder A")
        val recorderB = createRecorder(admin, "rec-b-$suffix@cluberp.local", "Recorder B")
        val outsider = createRecorder(admin, "rec-x-$suffix@cluberp.local", "Outsider")

        val fixture = post(
            admin,
            "/v1/fixtures",
            """{"squadId":"$squadId","homeAway":"home","kickoffAt":"2026-12-31T10:00:00.000Z"}""",
        )
        val fixtureId = fixture["id"]!!.jsonPrimitive.content
        put(admin, "/v1/fixtures/$fixtureId/squad", """{"players":[{"playerId":"$playerId","jerseyNumber":"10"}]}""")

        val config = get(admin, "/v1/sync/config")
        val decoded = json.decodeFromString(SyncConfigResponse.serializer(), config.toString())
        val matchTemplate = decoded.templates.upserts.first { it.kind == "match" }
        assertTrue(matchTemplate.definition.parameters.isNotEmpty())
        val parameterVersionId = matchTemplate.definition.parameters.first().parameterVersionId
        val eventCode = decoded.parameters.upserts
            .first { it.id == matchTemplate.definition.parameters.first().parameterId }
            .code

        val offlineTx = UUID.randomUUID().toString()
        val offlinePayload = matchEventBatch(offlineTx, fixtureId, playerId, parameterVersionId, eventCode, squadId)
        val applied = post(recorderA.session, "/v1/sync/transactions", offlinePayload)
        val appliedResult = applied["results"]!!.jsonArray.first().jsonObject
        assertEquals("applied", appliedResult["status"]!!.jsonPrimitive.content)
        val serverId = appliedResult["serverId"]!!.jsonPrimitive.content

        val replay = post(recorderA.session, "/v1/sync/transactions", offlinePayload)
        val replayResult = replay["results"]!!.jsonArray.first().jsonObject
        assertEquals("duplicate", replayResult["status"]!!.jsonPrimitive.content)
        assertEquals(serverId, replayResult["serverId"]!!.jsonPrimitive.content)
        assertEquals(1, eventCount(admin, fixtureId, playerId, eventCode))

        val undoBeforeSyncTx = UUID.randomUUID().toString()
        val undoBeforeOriginal = UUID.randomUUID().toString()
        val undoBefore = post(
            recorderA.session,
            "/v1/sync/transactions",
            """
            {"transactions":[
              {"clientTransactionId":"$undoBeforeOriginal","type":"match.event","occurredAt":"2026-12-31T10:05:00.000Z","squadId":"$squadId",
               "payload":{"fixtureId":"$fixtureId","playerId":"$playerId","parameterVersionId":"$parameterVersionId","eventCode":"$eventCode"}},
              {"clientTransactionId":"$undoBeforeSyncTx","type":"match.event.reversal","occurredAt":"2026-12-31T10:06:00.000Z","squadId":"$squadId",
               "payload":{"reversesClientTransactionId":"$undoBeforeOriginal"}}
            ]}
            """.trimIndent(),
        )
        assertEquals(
            listOf("applied", "applied"),
            undoBefore["results"]!!.jsonArray.map { it.jsonObject["status"]!!.jsonPrimitive.content },
        )
        assertEquals(1, eventCount(admin, fixtureId, playerId, eventCode))

        val undoAfter = post(
            recorderA.session,
            "/v1/sync/transactions",
            """
            {"transactions":[{
              "clientTransactionId":"${UUID.randomUUID()}",
              "type":"match.event.reversal",
              "occurredAt":"2026-12-31T10:07:00.000Z",
              "squadId":"$squadId",
              "payload":{"reversesServerId":"$serverId"}
            }]}
            """.trimIndent(),
        )
        assertEquals("applied", undoAfter["results"]!!.jsonArray.first().jsonObject["status"]!!.jsonPrimitive.content)
        assertEquals(0, eventCount(admin, fixtureId, playerId, eventCode))

        put(
            admin,
            "/v1/fixtures/$fixtureId/recorders",
            """{"userIds":["${recorderA.userId}","${recorderB.userId}"]}""",
        )
        val aTx = UUID.randomUUID().toString()
        val bTx = UUID.randomUUID().toString()
        assertEquals(
            "applied",
            post(recorderA.session, "/v1/sync/transactions", matchEventBatch(aTx, fixtureId, playerId, parameterVersionId, eventCode, squadId))
                ["results"]!!.jsonArray.first().jsonObject["status"]!!.jsonPrimitive.content,
        )
        assertEquals(
            "applied",
            post(recorderB.session, "/v1/sync/transactions", matchEventBatch(bTx, fixtureId, playerId, parameterVersionId, eventCode, squadId))
                ["results"]!!.jsonArray.first().jsonObject["status"]!!.jsonPrimitive.content,
        )
        assertEquals(2, eventCount(admin, fixtureId, playerId, eventCode))
        assertEquals(2, eventCount(recorderA.session, fixtureId, playerId, eventCode))
        assertEquals(2, eventCount(recorderB.session, fixtureId, playerId, eventCode))

        val refused = postRaw(
            outsider.session,
            "/v1/sync/transactions",
            matchEventBatch(UUID.randomUUID().toString(), fixtureId, playerId, parameterVersionId, eventCode, squadId),
        )
        val refusedJson = json.parseToJsonElement(refused.body).jsonObject
        assertEquals("rejected", refusedJson["results"]!!.jsonArray.first().jsonObject["status"]!!.jsonPrimitive.content)
        assertEquals(2, eventCount(admin, fixtureId, playerId, eventCode))
    }

    private data class Session(val token: String, val tenantId: String)
    private data class Recorder(val session: Session, val userId: String)
    private data class RawResponse(val code: Int, val body: String)

    private fun createRecorder(admin: Session, email: String, name: String): Recorder {
        val created = post(
            admin,
            "/v1/users",
            """{"email":"$email","displayName":"$name","password":"ClubERP!record1","roleKey":"editor","permissions":["fixtures.view","performance.view","performance.create"]}""",
        )
        val userId = created["id"]?.jsonPrimitive?.content
            ?: created["user"]?.jsonObject?.get("id")?.jsonPrimitive?.content
            ?: error("create user did not return an id: $created")
        return Recorder(login(email, "ClubERP!record1"), userId)
    }

    private fun eventCount(session: Session, fixtureId: String, playerId: String, eventCode: String): Int {
        val items = get(session, "/v1/fixtures/$fixtureId/performance-events")["items"]!!.jsonArray.map { it.jsonObject }
        val reversed = items.filter { it["eventKind"]?.jsonPrimitive?.content == "reversal" }
            .mapNotNull { it["reversesEventId"]?.jsonPrimitive?.content }
            .toSet()
        return items.count {
            it["eventKind"]?.jsonPrimitive?.content == "event" &&
                it["playerId"]?.jsonPrimitive?.content == playerId &&
                it["eventCode"]?.jsonPrimitive?.content == eventCode &&
                it["id"]?.jsonPrimitive?.content !in reversed
        }
    }

    private fun matchEventBatch(
        clientTransactionId: String,
        fixtureId: String,
        playerId: String,
        parameterVersionId: String,
        eventCode: String,
        squadId: String,
    ) = """
        {"transactions":[{
          "clientTransactionId":"$clientTransactionId",
          "type":"match.event",
          "occurredAt":"2026-12-31T10:01:00.000Z",
          "squadId":"$squadId",
          "payload":{"fixtureId":"$fixtureId","playerId":"$playerId","parameterVersionId":"$parameterVersionId","eventCode":"$eventCode"}
        }]}
    """.trimIndent()

    private fun login(email: String, password: String): Session {
        val body = postRaw(null, "/v1/auth/login", """{"email":"$email","password":"$password"}""")
        val obj = json.parseToJsonElement(body.body).jsonObject
        return Session(
            token = obj["accessToken"]!!.jsonPrimitive.content,
            tenantId = obj["tenantId"]!!.jsonPrimitive.content,
        )
    }

    private fun get(session: Session, path: String) =
        json.parseToJsonElement(request(session, "GET", path, null).also { assertTrue("$path -> ${it.code} ${it.body}", it.code in 200..299) }.body).jsonObject

    private fun post(session: Session, path: String, body: String) =
        json.parseToJsonElement(postRaw(session, path, body).also { assertTrue("$path -> ${it.code} ${it.body}", it.code in 200..299) }.body).jsonObject

    private fun put(session: Session, path: String, body: String) =
        json.parseToJsonElement(request(session, "PUT", path, body).also { assertTrue("$path -> ${it.code} ${it.body}", it.code in 200..299) }.body).jsonObject

    private fun postRaw(session: Session?, path: String, body: String) = request(session, "POST", path, body)

    private fun request(session: Session?, method: String, path: String, body: String?): RawResponse {
        val builder = Request.Builder().url(base + path)
        if (session != null) {
            builder.header("Authorization", "Bearer ${session.token}")
            builder.header("x-tenant-id", session.tenantId)
        }
        val payload = body?.toRequestBody("application/json".toMediaType())
        when (method) {
            "GET" -> builder.get()
            "POST" -> builder.post(payload ?: "".toRequestBody("application/json".toMediaType()))
            "PUT" -> builder.put(payload ?: "".toRequestBody("application/json".toMediaType()))
        }
        client.newCall(builder.build()).execute().use { response ->
            return RawResponse(response.code, response.body?.string().orEmpty())
        }
    }
}
