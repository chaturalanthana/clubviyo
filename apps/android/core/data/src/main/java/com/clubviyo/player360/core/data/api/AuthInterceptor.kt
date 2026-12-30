package com.clubviyo.player360.core.data.api

import com.clubviyo.player360.core.data.auth.SessionStore
import java.util.UUID
import javax.inject.Inject
import javax.inject.Singleton
import okhttp3.Interceptor
import okhttp3.Response

@Singleton
class AuthInterceptor @Inject constructor(
    private val sessionStore: SessionStore,
) : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val original = chain.request()
        val snapshot = sessionStore.snapshot()
        val path = original.url.encodedPath
        val accept = if (path.contains("/photo")) "image/*,application/json" else "application/json"
        val builder = original.newBuilder()
            .header("Accept", accept)
            .header(ApiHeaders.CORRELATION, original.header(ApiHeaders.CORRELATION) ?: UUID.randomUUID().toString())
        val token = snapshot.accessToken
        if (!token.isNullOrBlank() && original.header(ApiHeaders.AUTHORIZATION) == null) {
            builder.header(ApiHeaders.AUTHORIZATION, "Bearer $token")
        }
        val needsTenant = !path.startsWith("/v1/auth/") && !path.startsWith("/v1/platform/")
        val tenantId = snapshot.tenantId
        if (needsTenant && !tenantId.isNullOrBlank() && original.header(ApiHeaders.TENANT) == null) {
            builder.header(ApiHeaders.TENANT, tenantId)
        }
        return chain.proceed(builder.build())
    }
}
