package com.clubviyo.player360.core.data.api

import com.clubviyo.player360.core.data.auth.Permissions
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory

class MockServerContractTest {
    private lateinit var server: MockWebServer
    private val json = Json { ignoreUnknownKeys = true; explicitNulls = false }
    private val cookies = mutableListOf<Cookie>()

    @Before
    fun setUp() {
        server = MockWebServer()
        server.start()
    }

    @After
    fun tearDown() {
        server.shutdown()
    }

    @Test
    fun loginRefreshAndTenantHeaderFollowApiConventions() = runBlocking {
        server.enqueue(
            MockResponse()
                .setResponseCode(200)
                .addHeader("Set-Cookie", "cluberp_refresh=refresh-token; Path=/v1/auth; HttpOnly")
                .setBody(
                    """
                    {
                      "accessToken": "access-1",
                      "user": {
                        "id": "11111111-1111-1111-1111-111111111111",
                        "email": "clubadmin@cluberp.local",
                        "displayName": "Club Admin",
                        "mustChangePassword": false
                      },
                      "memberships": [{
                        "tenantId": "22222222-2222-2222-2222-222222222222",
                        "tenantName": "Colombo Rugby Club",
                        "roleId": "33333333-3333-3333-3333-333333333333",
                        "roleKey": "admin",
                        "permissions": ["dashboard.view", "players.view"]
                      }],
                      "tenantId": "22222222-2222-2222-2222-222222222222"
                    }
                    """.trimIndent(),
                ),
        )
        server.enqueue(
            MockResponse().setResponseCode(200).setBody("""{"accessToken":"access-2"}"""),
        )
        server.enqueue(
            MockResponse().setResponseCode(200).setBody(
                """
                {
                  "user": {
                    "id": "11111111-1111-1111-1111-111111111111",
                    "email": "clubadmin@cluberp.local",
                    "displayName": "Club Admin",
                    "mustChangePassword": false
                  },
                  "club": {
                    "id": "22222222-2222-2222-2222-222222222222",
                    "name": "Colombo Rugby Club",
                    "timezone": "Asia/Colombo"
                  },
                  "membership": {
                    "roleId": "33333333-3333-3333-3333-333333333333",
                    "roleKey": "admin",
                    "permissions": ["dashboard.view", "players.view"],
                    "squadScope": "all"
                  },
                  "squads": [],
                  "seasons": [],
                  "offlinePolicy": { "normalAccessHours": 72, "medicalAccessHours": 24 },
                  "serverTime": "2026-12-30T08:00:00.000Z"
                }
                """.trimIndent(),
            ),
        )

        val client = client()
        val retrofit = retrofit(client)
        val authApi = retrofit.create(AuthApi::class.java)
        val playerApi = retrofit.create(Player360Api::class.java)

        val login = authApi.login(LoginRequest("clubadmin@cluberp.local", "ClubERP!club1"))
        assertTrue(login.isSuccessful)
        assertEquals("access-1", login.body()!!.accessToken)
        assertTrue(cookies.any { it.name == "cluberp_refresh" && it.value == "refresh-token" })

        val loginRequest = server.takeRequest()
        assertEquals("/v1/auth/login", loginRequest.path)

        val refresh = authApi.refresh()
        assertEquals("access-2", refresh.body()!!.accessToken)
        val refreshRequest = server.takeRequest()
        assertTrue(refreshRequest.getHeader("Cookie")!!.contains("cluberp_refresh=refresh-token"))

        val context = playerApi.context()
        assertTrue(context.isSuccessful)
        val contextRequest = server.takeRequest()
        assertEquals("22222222-2222-2222-2222-222222222222", contextRequest.getHeader("x-tenant-id"))
        assertTrue(Permissions.has(context.body()!!.membership.permissions, "players.view"))
    }

    @Test
    fun transactionBatchReturnsAppliedDuplicateRejectedAndConflict() = runBlocking {
        server.enqueue(
            MockResponse().setResponseCode(200).setBody(
                """
                {
                  "results": [
                    { "clientTransactionId": "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", "status": "applied", "serverId": "s1" },
                    { "clientTransactionId": "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb", "status": "duplicate", "serverId": "s1" },
                    { "clientTransactionId": "cccccccc-cccc-cccc-cccc-cccccccccccc", "status": "rejected", "error": { "code": "VALIDATION_FAILED", "message": "Unknown player." } },
                    { "clientTransactionId": "dddddddd-dddd-dddd-dddd-dddddddddddd", "status": "conflict", "conflict": { "reason": "Attendance was updated by another coach." } }
                  ]
                }
                """.trimIndent(),
            ),
        )
        val api = retrofit(client()).create(Player360Api::class.java)
        val response = api.syncTransactions(
            SyncTransactionsRequest(
                transactions = listOf(
                    ClientTransactionDto(
                        clientTransactionId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
                        type = "attendance.upsert",
                        occurredAt = "2026-12-30T08:00:00.000Z",
                        squadId = "44444444-4444-4444-4444-444444444444",
                        payload = json.parseToJsonElement("""{"sessionId":"s","playerId":"p","status":"present"}""").let {
                            it as kotlinx.serialization.json.JsonObject
                        },
                    ),
                ),
            ),
        )
        val statuses = response.body()!!.results.map { it.status }
        assertEquals(
            listOf(
                TransactionStatus.APPLIED,
                TransactionStatus.DUPLICATE,
                TransactionStatus.REJECTED,
                TransactionStatus.CONFLICT,
            ),
            statuses,
        )
        val recorded = server.takeRequest()
        assertEquals("POST", recorded.method)
        assertEquals("/v1/sync/transactions", recorded.path)
    }

    @Test
    fun errorBodiesUseSharedShape() {
        val body = json.decodeFromString<ApiErrorBody>(
            """{"code":"UNAUTHENTICATED","message":"Email or password is incorrect.","correlationId":"abc"}""",
        )
        assertEquals("UNAUTHENTICATED", body.code)
        assertEquals("abc", body.correlationId)
    }

    private fun client(): OkHttpClient {
        val storedCookies = cookies
        val jar = object : CookieJar {
            override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
                storedCookies.addAll(cookies)
            }

            override fun loadForRequest(url: HttpUrl): List<Cookie> =
                cookies.filter { it.matches(url) }
        }
        return OkHttpClient.Builder()
            .cookieJar(jar)
            .addInterceptor { chain ->
                val request = chain.request()
                val builder = request.newBuilder()
                if (!request.url.encodedPath.startsWith("/v1/auth/")) {
                    builder.header("x-tenant-id", "22222222-2222-2222-2222-222222222222")
                    builder.header("Authorization", "Bearer access-2")
                }
                chain.proceed(builder.build())
            }
            .build()
    }

    private fun retrofit(client: OkHttpClient): Retrofit {
        val contentType = "application/json".toMediaType()
        return Retrofit.Builder()
            .baseUrl(server.url("/"))
            .client(client)
            .addConverterFactory(json.asConverterFactory(contentType))
            .build()
    }
}
