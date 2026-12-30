package com.clubviyo.player360.core.data.di

import com.clubviyo.player360.core.data.BuildConfig
import com.clubviyo.player360.core.data.api.AuthApi
import com.clubviyo.player360.core.data.api.AuthInterceptor
import com.clubviyo.player360.core.data.api.Player360Api
import com.clubviyo.player360.core.data.api.TokenAuthenticator
import com.clubviyo.player360.core.data.auth.EncryptedSessionStore
import com.clubviyo.player360.core.data.auth.PersistentCookieJar
import com.clubviyo.player360.core.data.auth.SessionStore
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import dagger.Binds
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.components.SingletonComponent
import javax.inject.Singleton
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.logging.HttpLoggingInterceptor
import retrofit2.Retrofit

@Module
@InstallIn(SingletonComponent::class)
abstract class SessionBindModule {
    @Binds
    @Singleton
    abstract fun bindSessionStore(store: EncryptedSessionStore): SessionStore
}

@Module
@InstallIn(SingletonComponent::class)
object DataModule {
    @Provides
    @Singleton
    fun json(): Json = Json {
        ignoreUnknownKeys = true
        explicitNulls = false
        encodeDefaults = true
    }

    @Provides
    @Singleton
    fun okHttp(
        cookieJar: PersistentCookieJar,
        authInterceptor: AuthInterceptor,
        authenticator: TokenAuthenticator,
    ): OkHttpClient {
        val logging = HttpLoggingInterceptor().apply {
            level = if (BuildConfig.DEBUG) HttpLoggingInterceptor.Level.BASIC else HttpLoggingInterceptor.Level.NONE
        }
        return OkHttpClient.Builder()
            .cookieJar(cookieJar)
            .addInterceptor(authInterceptor)
            .authenticator(authenticator)
            .addInterceptor(logging)
            .build()
    }

    @Provides
    @Singleton
    fun retrofit(client: OkHttpClient, json: Json): Retrofit {
        val contentType = "application/json".toMediaType()
        return Retrofit.Builder()
            .baseUrl(BuildConfig.API_BASE_URL)
            .client(client)
            .addConverterFactory(json.asConverterFactory(contentType))
            .build()
    }

    @Provides
    @Singleton
    fun authApi(retrofit: Retrofit): AuthApi = retrofit.create(AuthApi::class.java)

    @Provides
    @Singleton
    fun player360Api(retrofit: Retrofit): Player360Api = retrofit.create(Player360Api::class.java)
}
