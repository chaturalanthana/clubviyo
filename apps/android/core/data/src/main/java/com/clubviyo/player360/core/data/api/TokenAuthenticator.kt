package com.clubviyo.player360.core.data.api

import com.clubviyo.player360.core.data.auth.SessionStore
import javax.inject.Inject
import javax.inject.Provider
import javax.inject.Singleton
import kotlinx.coroutines.runBlocking
import okhttp3.Authenticator
import okhttp3.Request
import okhttp3.Response
import okhttp3.Route

@Singleton
class TokenAuthenticator @Inject constructor(
    private val sessionStore: SessionStore,
    private val authApi: Provider<AuthApi>,
) : Authenticator {
    override fun authenticate(route: Route?, response: Response): Request? {
        if (responseCount(response) >= 2) return null
        if (response.request.url.encodedPath.startsWith("/v1/auth/refresh")) return null
        if (response.request.url.encodedPath.startsWith("/v1/auth/login")) return null
        // Only a refused refresh means the sign-in expired. A dropped connection throws and must not look like one.
        val refreshed = runBlocking { authApi.get().refresh() }
        if (isTemporaryServerError(refreshed.code())) throw ServerUnavailableException()
        val token = refreshed.body()?.accessToken ?: return null
        sessionStore.saveAccessToken(token)
        return response.request.newBuilder()
            .header(ApiHeaders.AUTHORIZATION, "Bearer $token")
            .build()
    }

    private fun responseCount(response: Response): Int {
        var current: Response? = response
        var count = 1
        while (current?.priorResponse != null) {
            count++
            current = current.priorResponse
        }
        return count
    }
}
