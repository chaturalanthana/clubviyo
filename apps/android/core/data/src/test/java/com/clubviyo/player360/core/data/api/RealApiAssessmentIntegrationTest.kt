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
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Test

class RealApiAssessmentIntegrationTest {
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
    fun rugbyCricketAndPinnedTemplateVersionSubmitAgainstSeededApi() = runBlocking {
        val admin = login("clubadmin@cluberp.local", "ClubERP!club1")
        val context = get(admin, "/v1/me/context")
        val zone = context["club"]!!.jsonObject["timezone"]!!.jsonPrimitive.content
        assertTrue(zone.isNotBlank())
        val squadId = context["squads"]!!.jsonArray.first().jsonObject["id"]!!.jsonPrimitive.content
        val pull = get(admin, "/v1/sync/squads/$squadId")
        val playerId = pull["players"]!!.jsonObject["upserts"]!!.jsonArray.first().jsonObject["id"]!!.jsonPrimitive.content

        val configJson = get(admin, "/v1/sync/config")
        val config = json.decodeFromString(SyncConfigResponse.serializer(), configJson.toString())
        val rugbyTemplate = config.templates.upserts.first { it.code == "rapid_assess" && it.kind == "assessment" }
        val rugbySprint = config.parameters.upserts.first { it.code == "sprint_10m" }
        val rugbyRating = config.parameters.upserts.first { it.code == "coach_rating" }
        val ratingItem = config.optionSets.upserts.first { it.id == rugbyRating.optionSetId }.items.first()
        val rugbySprintVersion = rugbyTemplate.definition.parameters.first { it.parameterId == rugbySprint.id }.parameterVersionId
        val rugbyRatingVersion = rugbyTemplate.definition.parameters.first { it.parameterId == rugbyRating.id }.parameterVersionId
        assertTrue(rugbySprintVersion.isNotBlank())
        assertEquals(1.4, rugbySprint.minValue)
        assertEquals(3.0, rugbySprint.maxValue)

        val rugbyTx = UUID.randomUUID().toString()
        val rugbyAssessmentId = UUID.randomUUID().toString()
        val rugbyApplied = submit(
            admin,
            squadId,
            rugbyTx,
            rugbyAssessmentId,
            rugbyTemplate.versionId,
            playerId,
            """
            [
              {"parameterId":"${rugbySprint.id}","parameterVersionId":"$rugbySprintVersion","numericValue":1.8},
              {"parameterId":"${rugbyRating.id}","parameterVersionId":"$rugbyRatingVersion","optionItemId":"${ratingItem.id}"}
            ]
            """.trimIndent(),
        )
        assertEquals("applied", rugbyApplied["status"]!!.jsonPrimitive.content)
        val rugbyReplay = submit(
            admin,
            squadId,
            rugbyTx,
            rugbyAssessmentId,
            rugbyTemplate.versionId,
            playerId,
            """
            [
              {"parameterId":"${rugbySprint.id}","parameterVersionId":"$rugbySprintVersion","numericValue":1.8},
              {"parameterId":"${rugbyRating.id}","parameterVersionId":"$rugbyRatingVersion","optionItemId":"${ratingItem.id}"}
            ]
            """.trimIndent(),
        )
        assertEquals("duplicate", rugbyReplay["status"]!!.jsonPrimitive.content)
        assertEquals("applied", rugbyReplay["originalStatus"]!!.jsonPrimitive.content)

        val suffix = UUID.randomUUID().toString().take(8)
        val cricket = post(admin, "/v1/sports", """{"name":"Cricket $suffix","code":"cricket_$suffix"}""")
        val cricketId = cricket["id"]!!.jsonPrimitive.content
        val runs = post(
            admin,
            "/v1/parameters",
            """{"name":"Runs","code":"runs_$suffix","sportId":"$cricketId","definition":{"valueType":"integer","minValue":0,"maxValue":50,"scoringMethod":"none"}}""",
        )
        val strike = post(
            admin,
            "/v1/parameters",
            """{"name":"On strike","code":"on_strike_$suffix","sportId":"$cricketId","definition":{"valueType":"boolean","scoringMethod":"none"}}""",
        )
        val cricketTemplate = post(
            admin,
            "/v1/templates",
            """{"name":"Nets","code":"nets_$suffix","kind":"assessment","sportId":"$cricketId","definition":{"parameters":[{"parameterId":"${runs["id"]!!.jsonPrimitive.content}","required":true},{"parameterId":"${strike["id"]!!.jsonPrimitive.content}","required":true}]}}""",
        )
        val cricketConfig = json.decodeFromString(SyncConfigResponse.serializer(), get(admin, "/v1/sync/config").toString())
        val cricketRow = cricketConfig.templates.upserts.first { it.id == cricketTemplate["id"]!!.jsonPrimitive.content }
        val runsVersion = cricketRow.definition.parameters.first { it.parameterId == runs["id"]!!.jsonPrimitive.content }.parameterVersionId
        val strikeVersion = cricketRow.definition.parameters.first { it.parameterId == strike["id"]!!.jsonPrimitive.content }.parameterVersionId
        val cricketApplied = submit(
            admin,
            squadId,
            UUID.randomUUID().toString(),
            UUID.randomUUID().toString(),
            cricketRow.versionId,
            playerId,
            """
            [
              {"parameterId":"${runs["id"]!!.jsonPrimitive.content}","parameterVersionId":"$runsVersion","numericValue":12},
              {"parameterId":"${strike["id"]!!.jsonPrimitive.content}","parameterVersionId":"$strikeVersion","booleanValue":false}
            ]
            """.trimIndent(),
        )
        assertEquals("applied", cricketApplied["status"]!!.jsonPrimitive.content)

        val revised = patch(
            admin,
            "/v1/parameters/${rugbySprint.id}",
            """{"definition":{"valueType":"number","minValue":1.4,"maxValue":3,"scoringMethod":"none"}}""",
        )
        val newSprintVersion = revised["versionId"]!!.jsonPrimitive.content
        val republished = patch(
            admin,
            "/v1/templates/${rugbyTemplate.id}",
            """{"definition":{"parameters":[{"parameterId":"${rugbySprint.id}","parameterVersionId":"$newSprintVersion","required":true},{"parameterId":"${rugbyRating.id}","parameterVersionId":"$rugbyRatingVersion","required":true}]}}""",
        )
        val newTemplateVersion = republished["versionId"]!!.jsonPrimitive.content
        assertTrue(newTemplateVersion != rugbyTemplate.versionId)

        val pinned = submit(
            admin,
            squadId,
            UUID.randomUUID().toString(),
            UUID.randomUUID().toString(),
            rugbyTemplate.versionId,
            playerId,
            """
            [
              {"parameterId":"${rugbySprint.id}","parameterVersionId":"$rugbySprintVersion","numericValue":1.9},
              {"parameterId":"${rugbyRating.id}","parameterVersionId":"$rugbyRatingVersion","optionItemId":"${ratingItem.id}"}
            ]
            """.trimIndent(),
        )
        assertEquals("applied", pinned["status"]!!.jsonPrimitive.content)

        val mismatched = postAllowFailure(
            admin,
            "/v1/sync/transactions",
            transactionJson(
                UUID.randomUUID().toString(),
                squadId,
                UUID.randomUUID().toString(),
                newTemplateVersion,
                playerId,
                """
                [
                  {"parameterId":"${rugbySprint.id}","parameterVersionId":"$rugbySprintVersion","numericValue":1.9},
                  {"parameterId":"${rugbyRating.id}","parameterVersionId":"$rugbyRatingVersion","optionItemId":"${ratingItem.id}"}
                ]
                """.trimIndent(),
            ),
        )
        val mismatchStatus = mismatched["results"]!!.jsonArray.first().jsonObject["status"]!!.jsonPrimitive.content
        assertEquals("rejected", mismatchStatus)
    }

    private fun submit(
        session: Session,
        squadId: String,
        clientTransactionId: String,
        assessmentId: String,
        templateVersionId: String,
        playerId: String,
        valuesJson: String,
    ): JsonObject {
        val body = post(
            session,
            "/v1/sync/transactions",
            transactionJson(clientTransactionId, squadId, assessmentId, templateVersionId, playerId, valuesJson),
        )
        return body["results"]!!.jsonArray.first().jsonObject
    }

    private fun transactionJson(
        clientTransactionId: String,
        squadId: String,
        assessmentId: String,
        templateVersionId: String,
        playerId: String,
        valuesJson: String,
    ) = """
        {"transactions":[{
          "clientTransactionId":"$clientTransactionId",
          "type":"assessment.submit",
          "occurredAt":"2026-12-30T08:05:00.000Z",
          "squadId":"$squadId",
          "payload":{
            "id":"$assessmentId",
            "templateVersionId":"$templateVersionId",
            "playerId":"$playerId",
            "values":$valuesJson
          }
        }]}
    """.trimIndent()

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

    private fun postAllowFailure(session: Session, path: String, body: String): JsonObject {
        val request = Request.Builder()
            .url(base + path)
            .header("Authorization", "Bearer ${session.token}")
            .header("x-tenant-id", session.tenantId)
            .post(body.toRequestBody("application/json".toMediaType()))
            .build()
        client.newCall(request).execute().use { response ->
            val text = response.body?.string().orEmpty()
            assertTrue("$path -> ${response.code} $text", response.isSuccessful)
            return json.parseToJsonElement(text).jsonObject
        }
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
