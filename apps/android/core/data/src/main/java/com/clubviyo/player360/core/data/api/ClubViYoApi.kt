package com.clubviyo.player360.core.data.api

import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query

interface AuthApi {
    @POST("v1/auth/login")
    suspend fun login(@Body body: LoginRequest): Response<LoginResponse>

    @POST("v1/auth/refresh")
    suspend fun refresh(): Response<RefreshResponse>

    @POST("v1/auth/logout")
    suspend fun logout(): Response<Unit>

    @GET("v1/auth/me")
    suspend fun me(): Response<MeResponse>

    @POST("v1/auth/change-password")
    suspend fun changePassword(@Body body: ChangePasswordRequest): Response<OkResponse>
}

interface Player360Api {
    @GET("v1/me/context")
    suspend fun context(): Response<MeContextResponse>

    @GET("v1/sync/config")
    suspend fun syncConfig(@Query("since") since: String? = null): Response<SyncConfigResponse>

    @GET("v1/sync/squads/{id}")
    suspend fun syncSquad(
        @Path("id") squadId: String,
        @Query("since") since: String? = null,
    ): Response<SyncSquadResponse>

    @POST("v1/sync/transactions")
    suspend fun syncTransactions(@Body body: SyncTransactionsRequest): Response<SyncTransactionsResponse>

    @GET("v1/coaching/dashboard")
    suspend fun coachingDashboard(@Query("squadId") squadId: String): Response<CoachingDashboardResponse>

    @GET("v1/fixtures")
    suspend fun fixtures(): Response<FixtureListResponse>

    @GET("v1/opposition-teams")
    suspend fun oppositionTeams(): Response<ListResponse<NamedRecordDto>>

    @GET("v1/fixtures/{id}/squad")
    suspend fun matchSquad(@Path("id") fixtureId: String): Response<MatchSquadResponse>

    @GET("v1/fixtures/{id}/recorders")
    suspend fun matchRecorders(@Path("id") fixtureId: String): Response<MatchRecordersResponse>

    @GET("v1/fixtures/{id}/performance-events")
    suspend fun matchEvents(@Path("id") fixtureId: String): Response<MatchEventsResponse>

    @GET("v1/players/{id}/performance")
    suspend fun playerPerformance(@Path("id") playerId: String): Response<PlayerPerformanceResponse>
}
