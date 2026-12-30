package com.clubviyo.player360.core.data.auth

import com.clubviyo.player360.core.data.api.ApiErrorBody
import com.clubviyo.player360.core.data.api.ApiException
import com.clubviyo.player360.core.data.api.AuthApi
import com.clubviyo.player360.core.data.api.ChangePasswordRequest
import com.clubviyo.player360.core.data.api.LoginRequest
import com.clubviyo.player360.core.data.api.MeContextResponse
import com.clubviyo.player360.core.data.api.MembershipDto
import com.clubviyo.player360.core.data.api.Player360Api
import com.clubviyo.player360.core.data.api.UserDto
import com.clubviyo.player360.core.data.db.DatabaseProvider
import com.clubviyo.player360.core.data.sync.SyncScheduler
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import retrofit2.Response

data class AuthState(
    val user: UserDto?,
    val memberships: List<MembershipDto>,
    val tenantId: String?,
    val context: MeContextResponse?,
    val mustChangePassword: Boolean,
    val signedIn: Boolean,
)

@Singleton
class AuthRepository @Inject constructor(
    private val authApi: AuthApi,
    private val player360Api: Player360Api,
    private val sessionStore: SessionStore,
    private val cookieJar: PersistentCookieJar,
    private val databaseProvider: DatabaseProvider,
    private val syncScheduler: SyncScheduler,
    private val json: Json,
) {
    fun currentState(): AuthState {
        val snap = sessionStore.snapshot()
        return AuthState(
            user = snap.user,
            memberships = snap.memberships,
            tenantId = snap.tenantId,
            context = null,
            mustChangePassword = snap.user?.mustChangePassword == true,
            signedIn = !snap.accessToken.isNullOrBlank() || cookieJar.hasRefreshCookie(),
        )
    }

    suspend fun restore(): AuthState {
        if (!cookieJar.hasRefreshCookie() && sessionStore.snapshot().accessToken.isNullOrBlank()) {
            return signedOut()
        }
        if (sessionStore.snapshot().accessToken.isNullOrBlank()) {
            val refreshed = authApi.refresh()
            val token = refreshed.body()?.accessToken
            if (!refreshed.isSuccessful || token.isNullOrBlank()) {
                cookieJar.clear()
                sessionStore.clearSessionSecrets()
                return signedOut()
            }
            sessionStore.saveAccessToken(token)
        }
        val me = authApi.me()
        if (!me.isSuccessful) {
            val refreshed = authApi.refresh()
            val token = refreshed.body()?.accessToken
            if (refreshed.isSuccessful && !token.isNullOrBlank()) {
                sessionStore.saveAccessToken(token)
                val retry = authApi.me()
                if (retry.isSuccessful) return afterIdentity(retry.body()!!.user, retry.body()!!.memberships)
            }
            return currentState().copy(signedIn = sessionStore.snapshot().user != null)
        }
        return afterIdentity(me.body()!!.user, me.body()!!.memberships)
    }

    suspend fun login(email: String, password: String): AuthState {
        val response = authApi.login(LoginRequest(email.trim(), password))
        val body = response.body()
        if (!response.isSuccessful || body == null) throw response.toApiException(json)
        val tenantId = body.tenantId ?: body.memberships.firstOrNull()?.tenantId
        sessionStore.saveLogin(body.accessToken, body.user, body.memberships, tenantId)
        return afterIdentity(body.user, body.memberships)
    }

    suspend fun selectTenant(tenantId: String): AuthState {
        sessionStore.saveTenant(tenantId)
        val snap = sessionStore.snapshot()
        val user = snap.user ?: return signedOut()
        return afterIdentity(user, snap.memberships)
    }

    suspend fun changePassword(currentPassword: String?, newPassword: String): AuthState {
        val response = authApi.changePassword(ChangePasswordRequest(currentPassword, newPassword))
        if (!response.isSuccessful) throw response.toApiException(json)
        val user = sessionStore.snapshot().user?.copy(mustChangePassword = false)
        if (user != null) sessionStore.saveUser(user)
        val me = authApi.me()
        return if (me.isSuccessful && me.body() != null) {
            afterIdentity(me.body()!!.user, me.body()!!.memberships)
        } else {
            currentState().copy(mustChangePassword = false, user = user)
        }
    }

    suspend fun unsentCount(): Int {
        val db = databaseProvider.currentOrNull() ?: return 0
        return db.outboxDao().unsentCount()
    }

    suspend fun logout() {
        runCatching { authApi.logout() }
        cookieJar.clear()
        sessionStore.clearSessionSecrets()
        syncScheduler.cancel()
        databaseProvider.close()
        // Encrypted partition files stay on disk for the same user's next login.
    }

    private suspend fun afterIdentity(user: UserDto, memberships: List<MembershipDto>): AuthState {
        sessionStore.saveUser(user)
        val tenantId = sessionStore.snapshot().tenantId ?: memberships.firstOrNull()?.tenantId
        if (tenantId != null) sessionStore.saveTenant(tenantId)
        var context: MeContextResponse? = null
        if (!user.mustChangePassword && tenantId != null) {
            databaseProvider.open(user.id, tenantId)
            context = runCatching { fetchContext() }.getOrNull()
            if (context != null) {
                databaseProvider.currentOrNull()?.contextDao()?.put(
                    com.clubviyo.player360.core.data.db.CachedContextEntity(
                        json = json.encodeToString(MeContextResponse.serializer(), context),
                        fetchedAtEpochMs = System.currentTimeMillis(),
                    ),
                )
                sessionStore.markServerCheck(System.currentTimeMillis())
                syncScheduler.enqueuePeriodic()
                syncScheduler.enqueueNow()
            } else {
                // Existing API does not yet expose /v1/me/context. Keep the session
                // and let navigation fall back to membership permissions.
                syncScheduler.enqueuePeriodic()
            }
        }
        return AuthState(
            user = user,
            memberships = memberships,
            tenantId = tenantId,
            context = context,
            mustChangePassword = user.mustChangePassword,
            signedIn = true,
        )
    }

    private suspend fun fetchContext(): MeContextResponse {
        val response = player360Api.context()
        val body = response.body()
        if (!response.isSuccessful || body == null) throw response.toApiException(json)
        return body
    }

    private fun signedOut() = AuthState(
        user = null,
        memberships = emptyList(),
        tenantId = null,
        context = null,
        mustChangePassword = false,
        signedIn = false,
    )
}

fun Response<*>.toApiException(json: Json): ApiException {
    val raw = errorBody()?.string()
    val parsed = raw?.let { runCatching { json.decodeFromString<ApiErrorBody>(it) }.getOrNull() }
    return ApiException(
        status = code(),
        body = parsed,
        message = parsed?.message ?: "Request failed (${code()}).",
    )
}
