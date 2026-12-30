package com.clubviyo.player360.core.data.sync

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import androidx.work.Configuration
import androidx.work.WorkManager
import com.clubviyo.player360.core.data.api.MembershipDto
import com.clubviyo.player360.core.data.api.Player360Api
import com.clubviyo.player360.core.data.api.UserDto
import com.clubviyo.player360.core.data.auth.SessionSnapshot
import com.clubviyo.player360.core.data.auth.SessionStore
import com.clubviyo.player360.core.data.crypto.DatabaseKeyManager
import com.clubviyo.player360.core.data.db.DatabaseProvider
import com.clubviyo.player360.core.data.db.Player360Database
import com.clubviyo.player360.core.data.di.DataModule
import com.clubviyo.player360.core.data.feature.AttendanceRepository
import com.clubviyo.player360.core.data.feature.FeatureAccess
import com.clubviyo.player360.core.data.profile.MedicalCache
import com.clubviyo.player360.core.data.profile.ProfileRepository
import kotlinx.serialization.json.Json
import okhttp3.HttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory

/** The app's real sync engine and repositories, with only the encrypted storage replaced. */
internal class SyncHarness(baseUrl: HttpUrl, client: OkHttpClient, session: SessionStore) {
    private val context = ApplicationProvider.getApplicationContext<Context>()
    private val provider = DatabaseProvider(context, DatabaseKeyManager(context))
    val json: Json = DataModule.json()
    val retrofit: Retrofit = Retrofit.Builder()
        .baseUrl(baseUrl)
        .client(client)
        .addConverterFactory(json.asConverterFactory("application/json".toMediaType()))
        .build()
    val db = Room.inMemoryDatabaseBuilder(context, Player360Database::class.java).allowMainThreadQueries().build()
    val engine: SyncEngine
    val attendance: AttendanceRepository
    val profile: ProfileRepository

    init {
        if (!WorkManager.isInitialized()) WorkManager.initialize(context, Configuration.Builder().build())
        val access = FeatureAccess(provider, session, json)
        val scheduler = SyncScheduler(context)
        engine = SyncEngine(
            retrofit.create(Player360Api::class.java),
            session,
            provider,
            json,
            MedicalCache(json),
            access,
            scheduler,
        )
        attendance = AttendanceRepository(provider, json, scheduler, access)
        profile = ProfileRepository(
            retrofit.create(Player360Api::class.java),
            provider,
            access,
            MedicalCache(json),
            json,
            scheduler,
        )
    }

    /** SQLCipher has no JVM library, so the provider is handed an unencrypted in-memory database. */
    fun openDatabase(userId: String, clubId: String) {
        mapOf("current" to db, "currentPartition" to DatabaseProvider.partitionKey(userId, clubId)).forEach { (name, value) ->
            DatabaseProvider::class.java.getDeclaredField(name).apply { isAccessible = true }.set(provider, value)
        }
    }
}

internal class InMemorySessionStore : SessionStore {
    @Volatile private var snapshot = SessionSnapshot(null, null, emptyList(), null, null)

    override fun snapshot() = snapshot

    override fun saveLogin(accessToken: String, user: UserDto, memberships: List<MembershipDto>, tenantId: String?) {
        snapshot = SessionSnapshot(accessToken, user, memberships, tenantId, null)
    }

    override fun saveAccessToken(accessToken: String) {
        snapshot = snapshot.copy(accessToken = accessToken)
    }

    override fun saveTenant(tenantId: String) {
        snapshot = snapshot.copy(tenantId = tenantId)
    }

    override fun saveUser(user: UserDto) {
        snapshot = snapshot.copy(user = user)
    }

    override fun markServerCheck(epochMs: Long) {
        snapshot = snapshot.copy(lastServerCheckEpochMs = epochMs)
    }

    override fun clearSessionSecrets() {
        snapshot = snapshot.copy(accessToken = null)
    }
}
