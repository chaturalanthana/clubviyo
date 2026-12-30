package com.clubviyo.player360.core.data.feature

import com.clubviyo.player360.core.data.api.MeContextResponse
import com.clubviyo.player360.core.data.auth.Permissions
import com.clubviyo.player360.core.data.auth.SessionStore
import com.clubviyo.player360.core.data.db.DatabaseProvider
import com.clubviyo.player360.core.data.offline.OfflineAccess
import com.clubviyo.player360.core.data.offline.OfflineAccessPolicy
import com.clubviyo.player360.core.data.offline.OfflinePolicy
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.serialization.json.Json

data class FeatureGate(
    val context: MeContextResponse?,
    val permissions: List<String>,
    val offlineAccess: OfflineAccess,
    val squadIds: List<String>,
) {
    fun can(permission: String): Boolean = Permissions.has(permissions, permission)

    fun canReadCache(): Boolean = OfflineAccessPolicy.canReadNormalCache(offlineAccess)

    fun canReadMedical(): Boolean = OfflineAccessPolicy.canReadMedical(offlineAccess)

    fun canRecord(): Boolean = true
}

@Singleton
class FeatureAccess @Inject constructor(
    private val databaseProvider: DatabaseProvider,
    private val sessionStore: SessionStore,
    private val json: Json,
) {
    suspend fun current(): FeatureGate {
        val db = databaseProvider.currentOrNull()
        val cached = db?.contextDao()?.get()
        val context = cached?.json?.let { runCatching { json.decodeFromString<MeContextResponse>(it) }.getOrNull() }
        val permissions = context?.membership?.permissions
            ?: sessionStore.snapshot().memberships.firstOrNull { it.tenantId == sessionStore.snapshot().tenantId }?.permissions
            ?: sessionStore.snapshot().memberships.firstOrNull()?.permissions
            ?: emptyList()
        val policy = OfflinePolicy(
            normalAccessHours = context?.offlinePolicy?.normalAccessHours ?: 72,
            medicalAccessHours = context?.offlinePolicy?.medicalAccessHours ?: 24,
        )
        val access = OfflineAccessPolicy.evaluate(
            lastServerCheckEpochMs = sessionStore.snapshot().lastServerCheckEpochMs,
            nowEpochMs = System.currentTimeMillis(),
            policy = policy,
        )
        return FeatureGate(
            context = context,
            permissions = permissions,
            offlineAccess = access,
            squadIds = context?.squads?.map { it.id }.orEmpty(),
        )
    }
}
