package com.clubviyo.player360.core.data.auth

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.clubviyo.player360.core.data.api.MembershipDto
import com.clubviyo.player360.core.data.api.UserDto
import dagger.hilt.android.qualifiers.ApplicationContext
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json

@Singleton
class EncryptedSessionStore @Inject constructor(
    @ApplicationContext context: Context,
    private val json: Json,
) : SessionStore {
    private val prefs: SharedPreferences

    init {
        val masterKey = MasterKey.Builder(context)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()
        prefs = EncryptedSharedPreferences.create(
            context,
            "player360.session",
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
        )
    }

    override fun snapshot(): SessionSnapshot {
        val memberships = prefs.getString(KEY_MEMBERSHIPS, null)?.let {
            json.decodeFromString<List<MembershipDto>>(it)
        } ?: emptyList()
        val user = prefs.getString(KEY_USER, null)?.let { json.decodeFromString<UserDto>(it) }
        return SessionSnapshot(
            accessToken = prefs.getString(KEY_ACCESS, null),
            user = user,
            memberships = memberships,
            tenantId = prefs.getString(KEY_TENANT, null),
            lastServerCheckEpochMs = prefs.getLong(KEY_LAST_CHECK, -1L).takeIf { it > 0L },
        )
    }

    override fun saveLogin(
        accessToken: String,
        user: UserDto,
        memberships: List<MembershipDto>,
        tenantId: String?,
    ) {
        prefs.edit()
            .putString(KEY_ACCESS, accessToken)
            .putString(KEY_USER, json.encodeToString(user))
            .putString(KEY_MEMBERSHIPS, json.encodeToString(memberships))
            .putString(KEY_TENANT, tenantId)
            .apply()
    }

    override fun saveAccessToken(accessToken: String) {
        prefs.edit().putString(KEY_ACCESS, accessToken).apply()
    }

    override fun saveTenant(tenantId: String) {
        prefs.edit().putString(KEY_TENANT, tenantId).apply()
    }

    override fun saveUser(user: UserDto) {
        prefs.edit().putString(KEY_USER, json.encodeToString(user)).apply()
    }

    override fun markServerCheck(epochMs: Long) {
        prefs.edit().putLong(KEY_LAST_CHECK, epochMs).apply()
    }

    override fun clearSessionSecrets() {
        prefs.edit()
            .remove(KEY_ACCESS)
            .remove(KEY_USER)
            .remove(KEY_MEMBERSHIPS)
            .remove(KEY_TENANT)
            .apply()
    }

    companion object {
        private const val KEY_ACCESS = "accessToken"
        private const val KEY_USER = "user"
        private const val KEY_MEMBERSHIPS = "memberships"
        private const val KEY_TENANT = "tenantId"
        private const val KEY_LAST_CHECK = "lastServerCheckEpochMs"
    }
}
