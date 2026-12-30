package com.clubviyo.player360.core.data.api

import java.util.UUID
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

class RealApiProfileIntegrationTest {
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
    fun medicalRedactionAvailabilityInjuryConflictAndPinnedEvaluation() {
        val admin = login("clubadmin@cluberp.local", "ClubERP!club1")
        val context = get(admin, "/v1/me/context")
        val timezone = context["club"]!!.jsonObject["timezone"]!!.jsonPrimitive.content
        assertTrue(timezone.isNotBlank())
        val squadId = context["squads"]!!.jsonArray.first().jsonObject["id"]!!.jsonPrimitive.content
        val pull = get(admin, "/v1/sync/squads/$squadId")
        val playerId = pull["players"]!!.jsonObject["upserts"]!!.jsonArray.first().jsonObject["id"]!!.jsonPrimitive.content

        val mediclessEmail = "nomedic-${UUID.randomUUID()}@cluberp.local"
        post(
            admin,
            "/v1/users",
            """{"email":"$mediclessEmail","displayName":"No Medic","password":"ClubERP!nomed1","roleKey":"editor","permissions":["players.view","training.view","performance.view","performance.edit","performance.create"]}""",
        )
        val medicless = login(mediclessEmail, "ClubERP!nomed1")
        val mediclessPull = get(medicless, "/v1/sync/squads/$squadId")
        val injuries = mediclessPull["injuries"]!!.jsonObject
        assertEquals(0, injuries["upserts"]!!.jsonArray.size)
        assertEquals(0, injuries["ids"]!!.jsonArray.size)
        val mediclessPlayer = mediclessPull["players"]!!.jsonObject["upserts"]!!.jsonArray
            .map { it.jsonObject }
            .first { it["id"]!!.jsonPrimitive.content == playerId }
        assertTrue(mediclessPlayer["medicalNotes"] == null || mediclessPlayer["medicalNotes"].toString() == "null")
        val mediclessPerformance = get(medicless, "/v1/players/$playerId/performance")
        assertEquals(0, mediclessPerformance["injuries"]!!.jsonArray.size)
        assertEquals(0, mediclessPerformance["injuryUpdates"]!!.jsonArray.size)

        val availabilityTx = UUID.randomUUID().toString()
        val availability = post(
            admin,
            "/v1/sync/transactions",
            """{"transactions":[{"clientTransactionId":"$availabilityTx","type":"availability.upsert","occurredAt":"2026-12-30T08:00:00.000Z","squadId":"$squadId","payload":{"playerId":"$playerId","status":"available","effectiveOn":"2026-12-30","notes":"Profile proof"}}]}""",
        )
        val availabilityResult = availability["results"]!!.jsonArray.first().jsonObject
        assertEquals("applied", availabilityResult["status"]!!.jsonPrimitive.content)
        val availabilityId = availabilityResult["serverId"]!!.jsonPrimitive.content
        val afterAvailability = get(admin, "/v1/sync/squads/$squadId")
        val storedAvailability = afterAvailability["availability"]!!.jsonObject["upserts"]!!.jsonArray
            .map { it.jsonObject }
            .first { it["id"]!!.jsonPrimitive.content == availabilityId }
        val updatedAt = storedAvailability["updatedAt"]!!.jsonPrimitive.content
        assertTrue(updatedAt.contains("T"))

        val conflictTx = UUID.randomUUID().toString()
        val conflict = post(
            admin,
            "/v1/sync/transactions",
            """{"transactions":[{"clientTransactionId":"$conflictTx","type":"availability.upsert","occurredAt":"2026-12-30T09:00:00.000Z","squadId":"$squadId","payload":{"playerId":"$playerId","status":"unavailable","effectiveOn":"2026-12-30","id":"$availabilityId","expectedUpdatedAt":"2020-01-01T00:00:00.000Z"}}]}""",
        )
        val conflictResult = conflict["results"]!!.jsonArray.first().jsonObject
        assertEquals("conflict", conflictResult["status"]!!.jsonPrimitive.content)
        val reason = conflictResult["conflict"]!!.jsonObject["reason"]!!.jsonPrimitive.content
        assertTrue(reason.isNotBlank())

        val injuryTx = UUID.randomUUID().toString()
        val injury = post(
            admin,
            "/v1/sync/transactions",
            """{"transactions":[{"clientTransactionId":"$injuryTx","type":"injury.upsert","occurredAt":"2026-12-30T08:10:00.000Z","squadId":"$squadId","payload":{"playerId":"$playerId","occurredOn":"2026-12-29","severity":"minor","notes":"Profile injury","status":"open"}}]}""",
        )
        assertEquals("applied", injury["results"]!!.jsonArray.first().jsonObject["status"]!!.jsonPrimitive.content)
        val adminPerformance = get(admin, "/v1/players/$playerId/performance")
        assertTrue(adminPerformance["injuries"]!!.jsonArray.isNotEmpty())

        val config = get(admin, "/v1/sync/config")
        var evaluation = config["templates"]!!.jsonObject["upserts"]!!.jsonArray
            .map { it.jsonObject }
            .firstOrNull { it["kind"]!!.jsonPrimitive.content == "evaluation" }
        if (evaluation == null) {
            val parameter = post(
                admin,
                "/v1/parameters",
                """{"name":"Coach rating","code":"coach_rating_${UUID.randomUUID().toString().take(8)}","definition":{"valueType":"number","minValue":1,"maxValue":5}}""",
            )
            val parameterId = parameter["id"]!!.jsonPrimitive.content
            val created = post(
                admin,
                "/v1/templates",
                """{"name":"Coach evaluation","code":"coach_eval_${UUID.randomUUID().toString().take(8)}","kind":"evaluation","definition":{"parameters":[{"parameterId":"$parameterId","required":true}]}}""",
            )
            evaluation = created
        }
        val templateVersionId = evaluation["versionId"]!!.jsonPrimitive.content
        val definitionSource = evaluation["definition"]?.jsonObject
            ?: evaluation["currentVersion"]!!.jsonObject["definition"]!!.jsonObject
        val definition = definitionSource["parameters"]!!.jsonArray.first().jsonObject
        val parameterId = definition["parameterId"]!!.jsonPrimitive.content
        val parameterVersionId = definition["parameterVersionId"]!!.jsonPrimitive.content
        val evaluationId = UUID.randomUUID().toString()
        val evaluationTx = UUID.randomUUID().toString()
        val submitted = post(
            admin,
            "/v1/sync/transactions",
            """{"transactions":[{"clientTransactionId":"$evaluationTx","type":"evaluation.submit","occurredAt":"2026-12-30T08:20:00.000Z","squadId":"$squadId","payload":{"id":"$evaluationId","playerId":"$playerId","templateVersionId":"$templateVersionId","values":[{"parameterId":"$parameterId","parameterVersionId":"$parameterVersionId","numericValue":4}]}}]}""",
        )
        assertEquals("applied", submitted["results"]!!.jsonArray.first().jsonObject["status"]!!.jsonPrimitive.content)
        val performance = get(admin, "/v1/players/$playerId/performance")
        val stored = performance["assessments"]!!.jsonArray.map { it.jsonObject }
            .first { it["id"]!!.jsonPrimitive.content == evaluationId }
        assertEquals("evaluation", stored["kind"]!!.jsonPrimitive.content)
        assertEquals(templateVersionId, stored["templateVersionId"]!!.jsonPrimitive.content)
        assertEquals(
            parameterVersionId,
            stored["values"]!!.jsonArray.first().jsonObject["parameterVersionId"]!!.jsonPrimitive.content,
        )
        assertFalse(stored["recordedAt"]!!.jsonPrimitive.content.isBlank())
    }

    private data class Session(val token: String, val tenantId: String)

    private fun login(email: String, password: String): Session {
        val text = postRaw(null, "/v1/auth/login", """{"email":"$email","password":"$password"}""")
        val obj = json.parseToJsonElement(text).jsonObject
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
