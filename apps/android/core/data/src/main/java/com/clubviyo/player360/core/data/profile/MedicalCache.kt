package com.clubviyo.player360.core.data.profile

import com.clubviyo.player360.core.data.api.PlayerPerformanceResponse
import com.clubviyo.player360.core.data.api.PlayerSyncDto
import com.clubviyo.player360.core.data.db.CachedPerformanceEntity
import com.clubviyo.player360.core.data.db.Player360Database
import com.clubviyo.player360.core.data.feature.FeatureGate
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json

@Singleton
class MedicalCache @Inject constructor(
    private val json: Json,
) {
    fun canSeeMedical(gate: FeatureGate): Boolean =
        gate.can("medical.view") && gate.canReadMedical()

    suspend fun enforce(db: Player360Database, canSeeMedical: Boolean) {
        if (canSeeMedical) return
        db.configCacheDao().deleteLike("squad:%:injuries")
        db.localInjuryDao().purgeSettled()
        db.playerCacheDao().all().forEach { row ->
            val player = runCatching { json.decodeFromString<PlayerSyncDto>(row.json) }.getOrNull() ?: return@forEach
            if (player.medicalNotes != null || row.medical) {
                db.playerCacheDao().upsertAll(
                    listOf(
                        row.copy(
                            json = json.encodeToString(player.copy(medicalNotes = null)),
                            medical = false,
                        ),
                    ),
                )
            }
        }
        db.performanceCacheDao().all().forEach { cached ->
            val performance = runCatching {
                json.decodeFromString<PlayerPerformanceResponse>(cached.json)
            }.getOrNull() ?: return@forEach
            if (performance.injuries.isNotEmpty() || performance.injuryUpdates.isNotEmpty()) {
                db.performanceCacheDao().put(
                    CachedPerformanceEntity(
                        playerId = cached.playerId,
                        json = json.encodeToString(
                            performance.copy(injuries = emptyList(), injuryUpdates = emptyList()),
                        ),
                        fetchedAtEpochMs = cached.fetchedAtEpochMs,
                    ),
                )
            }
        }
    }
}
