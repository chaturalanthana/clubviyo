package com.clubviyo.player360.core.data.api

import java.util.UUID
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Test

class RealApiSyncIntegrationTest {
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
    fun offlineSaveReplayConflictAndSquadRemovalAgainstSeededApi() = runBlocking {
        val admin = login("clubadmin@cluberp.local", "ClubERP!club1")
        val context = get(admin, "/v1/me/context")
        val squadId = context["squads"]!!.jsonArray.first().jsonObject["id"]!!.jsonPrimitive.content
        val tenantId = context["club"]!!.jsonObject["id"]!!.jsonPrimitive.content

        val coachEmail = "coach-${UUID.randomUUID()}@cluberp.local"
        post(
            admin,
            "/v1/users",
            """{"email":"$coachEmail","displayName":"Second Coach","password":"ClubERP!coach2","roleKey":"editor"}""",
        )

        val extraSquad = post(admin, "/v1/squads", """{"name":"Development XV"}""")
        val extraSquadId = extraSquad["id"]!!.jsonPrimitive.content
        val extraPlayer = post(
            admin,
            "/v1/players",
            """{"firstName":"Kasun","lastName":"Silva","squadId":"$squadId","jerseyNumber":"12"}""",
        )
        val extraPlayerId = extraPlayer["id"]!!.jsonPrimitive.content

        val session = post(
            admin,
            "/v1/training",
            """{"squadId":"$squadId","startsAt":"2026-12-30T08:00:00.000Z","notes":"Attendance sync"}""",
        )
        val sessionId = session["id"]!!.jsonPrimitive.content

        val pull = get(admin, "/v1/sync/squads/$squadId")
        val decodedPull = json.decodeFromString(SyncSquadResponse.serializer(), pull.toString())
        assertTrue(decodedPull.serverTime.contains("T"))
        val players = pull["players"]!!.jsonObject
        val playerId = players["upserts"]!!.jsonArray
            .map { it.jsonObject }
            .first { it["id"]!!.jsonPrimitive.content != extraPlayerId }["id"]!!.jsonPrimitive.content
        assertTrue(players["ids"]!!.jsonArray.any { it.jsonPrimitive.content == extraPlayerId })
        assertTrue(players["ids"]!!.jsonArray.any { it.jsonPrimitive.content == playerId })

        val firstTx = UUID.randomUUID().toString()
        val offlinePayload = """
            {"transactions":[{
              "clientTransactionId":"$firstTx",
              "type":"attendance.upsert",
              "occurredAt":"2026-12-30T08:05:00.000Z",
              "squadId":"$squadId",
              "payload":{"sessionId":"$sessionId","playerId":"$playerId","status":"present","remarks":"On time"}
            }]}
        """.trimIndent()
        val applied = post(admin, "/v1/sync/transactions", offlinePayload)
        val appliedResult = applied["results"]!!.jsonArray.first().jsonObject
        assertEquals("applied", appliedResult["status"]!!.jsonPrimitive.content)
        val serverId = appliedResult["serverId"]!!.jsonPrimitive.content

        val replay = post(admin, "/v1/sync/transactions", offlinePayload)
        val replayResult = replay["results"]!!.jsonArray.first().jsonObject
        assertEquals("duplicate", replayResult["status"]!!.jsonPrimitive.content)
        assertEquals("applied", replayResult["originalStatus"]!!.jsonPrimitive.content)
        assertEquals(serverId, replayResult["serverId"]!!.jsonPrimitive.content)

        val after = get(admin, "/v1/sync/squads/$squadId")
        val attendance = after["attendance"]!!.jsonObject["upserts"]!!.jsonArray
            .map { it.jsonObject }
            .first { it["playerId"]!!.jsonPrimitive.content == playerId && it["sessionId"]!!.jsonPrimitive.content == sessionId }
        val updatedAt = attendance["updatedAt"]!!.jsonPrimitive.content
        assertEquals(serverId, attendance["id"]!!.jsonPrimitive.content)

        val coach = login(coachEmail, "ClubERP!coach2")
        val conflictTx = UUID.randomUUID().toString()
        val conflict = post(
            coach,
            "/v1/sync/transactions",
            """
            {"transactions":[{
              "clientTransactionId":"$conflictTx",
              "type":"attendance.upsert",
              "occurredAt":"2026-12-30T08:10:00.000Z",
              "squadId":"$squadId",
              "payload":{
                "sessionId":"$sessionId",
                "playerId":"$playerId",
                "status":"absent",
                "expectedUpdatedAt":"2020-01-01T00:00:00.000Z"
              }
            }]}
            """.trimIndent(),
        )
        val conflictResult = conflict["results"]!!.jsonArray.first().jsonObject
        assertEquals("conflict", conflictResult["status"]!!.jsonPrimitive.content)
        assertEquals(
            "present",
            conflictResult["conflict"]!!.jsonObject["serverRecord"]!!.jsonObject["status"]!!.jsonPrimitive.content,
        )

        patch(
            admin,
            "/v1/players/$extraPlayerId",
            """{"firstName":"Kasun","lastName":"Silva","squadId":"$extraSquadId"}""",
        )
        val since = after["serverTime"]!!.jsonPrimitive.content
        val purged = get(admin, "/v1/sync/squads/$squadId?since=${java.net.URLEncoder.encode(since, Charsets.UTF_8)}")
        val remaining = purged["players"]!!.jsonObject["ids"]!!.jsonArray.map { it.jsonPrimitive.content }
        assertFalse(remaining.contains(extraPlayerId))
        assertTrue(remaining.contains(playerId))

        val config = get(admin, "/v1/sync/config")
        val decodedConfig = json.decodeFromString(SyncConfigResponse.serializer(), config.toString())
        listOf("sports", "measurementUnits", "optionSets", "parameters", "templates", "positions", "ageGroups", "venues")
            .forEach { key ->
                assertTrue(config[key]!!.jsonObject.containsKey("ids"))
            }
        assertTrue(decodedConfig.serverTime.isNotBlank())
        val dashboard = get(admin, "/v1/coaching/dashboard?squadId=$squadId")
        val decodedDashboard = json.decodeFromString(CoachingDashboardResponse.serializer(), dashboard.toString())
        assertEquals(squadId, decodedDashboard.squadId)
        assertTrue(updatedAt.isNotBlank())
        assertTrue(tenantId.isNotBlank())
    }

    @Test
    fun lateStatusSyncsAndCountsAsAttendedWhenTheClubSettingIsOn(): Unit = runBlocking {
        val admin = login("clubadmin@cluberp.local", "ClubERP!club1")
        val context = get(admin, "/v1/me/context")
        val squadId = context["squads"]!!.jsonArray.first().jsonObject["id"]!!.jsonPrimitive.content
        val sets = get(admin, "/v1/option-sets")
        val attendanceSet = sets["items"]!!.jsonArray.map { it.jsonObject }
            .first { it["code"]!!.jsonPrimitive.content == "attendance_status" }
        val attendanceSetId = attendanceSet["id"]!!.jsonPrimitive.content
        val existingLate = attendanceSet["items"]?.jsonArray?.map { it.jsonObject }
            ?.firstOrNull { it["code"]!!.jsonPrimitive.content == "late" }
        if (existingLate == null) {
            post(admin, "/v1/option-sets/$attendanceSetId/items", """{"code":"late","label":"Late"}""")
        } else if (existingLate["status"]?.jsonPrimitive?.content == "inactive") {
            patch(admin, "/v1/option-sets/$attendanceSetId/items/${existingLate["id"]!!.jsonPrimitive.content}", """{"status":"active"}""")
        }

        val config = get(admin, "/v1/sync/config")
        val decoded = json.decodeFromString(SyncConfigResponse.serializer(), config.toString())
        val late = decoded.optionSets.upserts
            .first { it.code == "attendance_status" }
            .items
            .first { it.code == "late" }
        assertEquals("Late", late.label)
        patch(
            admin,
            "/v1/option-sets/$attendanceSetId/items/${late.id}",
            """{"countsTowardAttendance":true}""",
        )

        val player = post(
            admin,
            "/v1/players",
            """{"firstName":"Late","lastName":"Check","squadId":"$squadId","jerseyNumber":"19"}""",
        )
        val playerId = player["id"]!!.jsonPrimitive.content
        val session = post(
            admin,
            "/v1/training",
            """{"squadId":"$squadId","startsAt":"2026-12-30T09:00:00.000Z","notes":"Late status"}""",
        )
        val sessionId = session["id"]!!.jsonPrimitive.content
        val before = get(admin, "/v1/coaching/dashboard?squadId=$squadId")
        val rateBefore = before["attendanceRate"]!!.jsonPrimitive.content.toInt()

        val tx = UUID.randomUUID().toString()
        val applied = post(
            admin,
            "/v1/sync/transactions",
            """
            {"transactions":[{
              "clientTransactionId":"$tx",
              "type":"attendance.upsert",
              "occurredAt":"2026-12-30T09:05:00.000Z",
              "squadId":"$squadId",
              "payload":{"sessionId":"$sessionId","playerId":"$playerId","status":"late","remarks":"Arrived late"}
            }]}
            """.trimIndent(),
        )
        assertEquals("applied", applied["results"]!!.jsonArray.first().jsonObject["status"]!!.jsonPrimitive.content)

        val pull = get(admin, "/v1/sync/squads/$squadId")
        val mark = pull["attendance"]!!.jsonObject["upserts"]!!.jsonArray
            .map { it.jsonObject }
            .first { it["playerId"]!!.jsonPrimitive.content == playerId && it["sessionId"]!!.jsonPrimitive.content == sessionId }
        assertEquals("late", mark["status"]!!.jsonPrimitive.content)

        val after = get(admin, "/v1/coaching/dashboard?squadId=$squadId")
        val decodedDashboard = json.decodeFromString(CoachingDashboardResponse.serializer(), after.toString())
        assertTrue(decodedDashboard.attendanceRate >= rateBefore)
        val switchedOff = patch(
            admin,
            "/v1/option-sets/$attendanceSetId/items/${late.id}",
            """{"countsTowardAttendance":false}""",
        )
        assertEquals("false", switchedOff["countsTowardAttendance"]!!.jsonPrimitive.content)
        val excluded = get(admin, "/v1/coaching/dashboard?squadId=$squadId")["attendanceRate"]!!.jsonPrimitive.content.toInt()
        assertTrue(excluded < decodedDashboard.attendanceRate)
        patch(admin, "/v1/option-sets/$attendanceSetId/items/${late.id}", """{"countsTowardAttendance":true}""")
    }

    private data class Session(val token: String, val tenantId: String)

    private fun login(email: String, password: String): Session {
        val body = postRaw(null, "/v1/auth/login", """{"email":"$email","password":"$password"}""")
        val obj = json.parseToJsonElement(body).jsonObject
        return Session(
            token = obj["accessToken"]!!.jsonPrimitive.content,
            tenantId = obj["tenantId"]!!.jsonPrimitive.content,
        )
    }

    private fun get(session: Session, path: String): JsonObject {
        val request = Request.Builder()
            .url(base + path)
            .header("Authorization", "Bearer ${session.token}")
            .header("x-tenant-id", session.tenantId)
            .get()
            .build()
        client.newCall(request).execute().use { response ->
            val text = response.body?.string().orEmpty()
            assertTrue("$path -> ${response.code} $text", response.isSuccessful)
            return json.parseToJsonElement(text).jsonObject
        }
    }

    private fun post(session: Session, path: String, body: String): JsonObject {
        val text = postRaw(session, path, body)
        return json.parseToJsonElement(text).jsonObject
    }

    private fun patch(session: Session, path: String, body: String): JsonObject {
        val request = Request.Builder()
            .url(base + path)
            .header("Authorization", "Bearer ${session.token}")
            .header("x-tenant-id", session.tenantId)
            .patch(body.toRequestBody("application/json".toMediaType()))
            .build()
        client.newCall(request).execute().use { response ->
            val text = response.body?.string().orEmpty()
            assertTrue("$path -> ${response.code} $text", response.isSuccessful)
            return json.parseToJsonElement(text).jsonObject
        }
    }

    private fun postRaw(session: Session?, path: String, body: String): String {
        val builder = Request.Builder()
            .url(base + path)
            .post(body.toRequestBody("application/json".toMediaType()))
        if (session != null) {
            builder.header("Authorization", "Bearer ${session.token}")
            builder.header("x-tenant-id", session.tenantId)
        }
        client.newCall(builder.build()).execute().use { response ->
            val text = response.body?.string().orEmpty()
            assertTrue("$path -> ${response.code} $text", response.isSuccessful)
            return text
        }
    }
}
