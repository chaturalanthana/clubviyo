package com.clubviyo.player360.core.data.auth

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import dagger.hilt.android.qualifiers.ApplicationContext
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl

/**
 * Persists the API's httpOnly refresh cookie (`cluberp_refresh`, path `/v1/auth`)
 * in EncryptedSharedPreferences, which is wrapped by the Android Keystore.
 */
@Singleton
class PersistentCookieJar @Inject constructor(
    @ApplicationContext context: Context,
    private val json: Json,
) : CookieJar {
    private val prefs: SharedPreferences
    private val lock = Any()

    init {
        val masterKey = MasterKey.Builder(context)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()
        prefs = EncryptedSharedPreferences.create(
            context,
            "player360.cookies",
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
        )
    }

    override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
        synchronized(lock) {
            val current = loadAll().toMutableList()
            cookies.forEach { incoming ->
                current.removeAll { stored ->
                    stored.name == incoming.name && stored.domain == incoming.domain && stored.path == incoming.path
                }
                if (!incoming.expiresAtExpired()) {
                    current += incoming.toStored()
                }
            }
            persist(current)
        }
    }

    override fun loadForRequest(url: HttpUrl): List<Cookie> {
        synchronized(lock) {
            val now = System.currentTimeMillis()
            val remaining = loadAll().filter { it.expiresAt >= now }
            if (remaining.size != loadAll().size) persist(remaining)
            return remaining.mapNotNull { it.toCookie() }.filter { it.matches(url) }
        }
    }

    fun clear() {
        synchronized(lock) {
            prefs.edit().remove(KEY_COOKIES).apply()
        }
    }

    fun hasRefreshCookie(): Boolean {
        synchronized(lock) {
            return loadAll().any { it.name == REFRESH_COOKIE && it.expiresAt >= System.currentTimeMillis() }
        }
    }

    private fun loadAll(): List<StoredCookie> {
        val raw = prefs.getString(KEY_COOKIES, null) ?: return emptyList()
        return runCatching { json.decodeFromString<List<StoredCookie>>(raw) }.getOrDefault(emptyList())
    }

    private fun persist(cookies: List<StoredCookie>) {
        prefs.edit().putString(KEY_COOKIES, json.encodeToString(cookies)).apply()
    }

    companion object {
        const val REFRESH_COOKIE = "cluberp_refresh"
        private const val KEY_COOKIES = "cookies"
    }
}

@Serializable
private data class StoredCookie(
    val name: String,
    val value: String,
    val expiresAt: Long,
    val domain: String,
    val path: String,
    val secure: Boolean,
    val httpOnly: Boolean,
    val hostOnly: Boolean,
)

private fun Cookie.toStored() = StoredCookie(
    name = name,
    value = value,
    expiresAt = expiresAt,
    domain = domain,
    path = path,
    secure = secure,
    httpOnly = httpOnly,
    hostOnly = hostOnly,
)

private fun StoredCookie.toCookie(): Cookie? = runCatching {
    Cookie.Builder()
        .name(name)
        .value(value)
        .expiresAt(expiresAt)
        .path(path)
        .apply {
            if (hostOnly) hostOnlyDomain(domain) else domain(domain)
            if (secure) secure()
            if (httpOnly) httpOnly()
        }
        .build()
}.getOrNull()

private fun Cookie.expiresAtExpired(): Boolean = expiresAt < System.currentTimeMillis()
