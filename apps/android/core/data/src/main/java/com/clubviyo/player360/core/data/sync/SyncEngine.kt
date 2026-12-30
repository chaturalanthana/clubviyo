package com.clubviyo.player360.core.data.sync

import android.util.Log
import com.clubviyo.player360.core.data.api.ClientTransactionDto
import com.clubviyo.player360.core.data.api.IdListDelta
import com.clubviyo.player360.core.data.api.Player360Api
import com.clubviyo.player360.core.data.api.SyncConfigResponse
import com.clubviyo.player360.core.data.api.SyncSquadResponse
import com.clubviyo.player360.core.data.api.SyncTransactionsRequest
import com.clubviyo.player360.core.data.api.TransactionConflictDto
import com.clubviyo.player360.core.data.api.TransactionResultDto
import com.clubviyo.player360.core.data.api.TransactionStatus
import com.clubviyo.player360.core.data.auth.SessionStore
import com.clubviyo.player360.core.data.db.CachedAttendanceEntity
import com.clubviyo.player360.core.data.db.CachedConfigEntity
import com.clubviyo.player360.core.data.db.CachedContextEntity
import com.clubviyo.player360.core.data.db.CachedPlayerEntity
import com.clubviyo.player360.core.data.db.CachedSessionEntity
import com.clubviyo.player360.core.data.db.DatabaseProvider
import com.clubviyo.player360.core.data.db.OutboxStatus
import com.clubviyo.player360.core.data.db.Player360Database
import com.clubviyo.player360.core.data.db.SyncMetaEntity
import com.clubviyo.player360.core.data.feature.ATTENDANCE_STATUS_SET
import com.clubviyo.player360.core.data.feature.FeatureAccess
import com.clubviyo.player360.core.data.offline.OfflineAccessPolicy
import com.clubviyo.player360.core.data.offline.OfflinePolicy
import com.clubviyo.player360.core.data.profile.MedicalCache
import java.io.IOException
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

@Singleton
class SyncEngine @Inject constructor(
    private val api: Player360Api,
    private val sessionStore: SessionStore,
    private val databaseProvider: DatabaseProvider,
    private val json: Json,
    private val medicalCache: MedicalCache,
    private val featureAccess: FeatureAccess,
) {
    private val _failed = MutableStateFlow(false)

    /** True after a run stopped on an unexpected error, until a later run succeeds. */
    val failed: StateFlow<Boolean> = _failed

    suspend fun syncOnce(): SyncRunResult {
        val result = try {
            run()
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: IOException) {
            SyncRunResult.Retry
        } catch (error: Exception) {
            // Only the type is logged. Serialization messages quote the data they failed on.
            Log.e(TAG, "Sync failed: ${error.javaClass.name}")
            SyncRunResult.Failed
        }
        when (result) {
            is SyncRunResult.Success -> _failed.value = false
            SyncRunResult.Failed -> _failed.value = true
            SyncRunResult.Retry, SyncRunResult.Skipped -> Unit
        }
        return result
    }

    private suspend fun run(): SyncRunResult {
        val snap = sessionStore.snapshot()
        val user = snap.user ?: return SyncRunResult.Skipped
        val tenantId = snap.tenantId ?: return SyncRunResult.Skipped
        val db = databaseProvider.open(user.id, tenantId)
        db.outboxDao().resetInFlight()

        val contextResponse = try {
            api.context()
        } catch (_: IOException) {
            null
        }
        if (contextResponse?.isSuccessful == true && contextResponse.body() != null) {
            val context = contextResponse.body()!!
            db.contextDao().put(
                CachedContextEntity(
                    json = json.encodeToString(context),
                    fetchedAtEpochMs = System.currentTimeMillis(),
                ),
            )
            sessionStore.markServerCheck(System.currentTimeMillis())
            db.syncMetaDao().put(SyncMetaEntity(KEY_POLICY_NORMAL, context.offlinePolicy.normalAccessHours.toString()))
            db.syncMetaDao().put(SyncMetaEntity(KEY_POLICY_MEDICAL, context.offlinePolicy.medicalAccessHours.toString()))

            pullConfig(db)
            context.squads.forEach { squad -> pullSquad(db, squad.id) }
            val gate = featureAccess.current()
            medicalCache.enforce(db, medicalCache.canSeeMedical(gate))
        } else {
            val gate = featureAccess.current()
            medicalCache.enforce(db, medicalCache.canSeeMedical(gate))
        }

        val pending = db.outboxDao().pending()
        if (pending.isEmpty()) return SyncRunResult.Success(0)

        var submitted = 0
        pending.chunked(MAX_BATCH).forEach { chunk ->
            chunk.forEach { row ->
                db.outboxDao().updateResult(row.clientTransactionId, OutboxStatus.IN_FLIGHT, null, row.serverResultJson)
            }
            val request = SyncTransactionsRequest(
                transactions = chunk.map { row ->
                    ClientTransactionDto(
                        clientTransactionId = row.clientTransactionId,
                        type = row.type,
                        occurredAt = row.occurredAt,
                        squadId = row.squadId,
                        payload = json.parseToJsonElement(row.payloadJson).jsonObject,
                    )
                },
            )
            val response = try {
                api.syncTransactions(request)
            } catch (_: IOException) {
                chunk.forEach { row ->
                    db.outboxDao().updateResult(row.clientTransactionId, OutboxStatus.PENDING, "Network or server error", null)
                }
                return SyncRunResult.Retry
            }
            if (!response.isSuccessful || response.body() == null) {
                chunk.forEach { row ->
                    db.outboxDao().updateResult(row.clientTransactionId, OutboxStatus.PENDING, "Network or server error", null)
                }
                return SyncRunResult.Retry
            }
            applyResults(db, response.body()!!.results)
            submitted += chunk.size
        }
        sessionStore.markServerCheck(System.currentTimeMillis())
        refreshPushedAttendance(db, pending.filter { it.type == "attendance.upsert" }.mapNotNull { it.squadId }.distinct())
        return SyncRunResult.Success(submitted)
    }

    suspend fun applyResults(
        db: Player360Database,
        results: List<TransactionResultDto>,
    ) {
        results.forEach { result ->
            val effective = when (result.status) {
                TransactionStatus.DUPLICATE -> result.originalStatus ?: TransactionStatus.APPLIED
                else -> result.status
            }
            val status = when (effective) {
                TransactionStatus.APPLIED -> OutboxStatus.APPLIED
                TransactionStatus.DUPLICATE -> OutboxStatus.DUPLICATE
                TransactionStatus.REJECTED -> OutboxStatus.REJECTED
                TransactionStatus.CONFLICT -> OutboxStatus.CONFLICT
                else -> OutboxStatus.PENDING
            }.let { mapped ->
                if (result.status == TransactionStatus.DUPLICATE && mapped == OutboxStatus.APPLIED) {
                    OutboxStatus.DUPLICATE
                } else {
                    mapped
                }
            }
            db.outboxDao().updateResult(
                id = result.clientTransactionId,
                status = status,
                error = result.error?.message ?: result.conflict?.reason,
                result = json.encodeToString(TransactionResultDto.serializer(), result),
            )
            when (status) {
                OutboxStatus.APPLIED, OutboxStatus.DUPLICATE -> {
                    db.localAttendanceDao().markSettled(result.clientTransactionId)
                    db.localMatchEventDao().markSettled(result.clientTransactionId, result.serverId)
                    db.localAvailabilityDao().markSettled(result.clientTransactionId)
                    db.localInjuryDao().markSettled(result.clientTransactionId)
                }
                OutboxStatus.CONFLICT -> {
                    val conflictJson = result.conflict?.let {
                        json.encodeToString(TransactionConflictDto.serializer(), it)
                    }
                    if (conflictJson != null) {
                        db.localAttendanceDao().markConflict(result.clientTransactionId, conflictJson)
                        db.localAvailabilityDao().markConflict(result.clientTransactionId, conflictJson)
                        db.localInjuryDao().markConflict(result.clientTransactionId, conflictJson)
                    }
                }
            }
        }
    }

    suspend fun currentOfflineAccess(nowEpochMs: Long = System.currentTimeMillis()): com.clubviyo.player360.core.data.offline.OfflineAccess {
        val gate = featureAccess.current()
        val policy = OfflinePolicy(
            normalAccessHours = gate.context?.offlinePolicy?.normalAccessHours ?: 72,
            medicalAccessHours = gate.context?.offlinePolicy?.medicalAccessHours ?: 24,
        )
        return OfflineAccessPolicy.evaluate(
            lastServerCheckEpochMs = sessionStore.snapshot().lastServerCheckEpochMs,
            nowEpochMs = nowEpochMs,
            policy = policy,
        )
    }

    /** The pull at the start of the run predates the push, so cached marks would lag what was just saved. */
    private suspend fun refreshPushedAttendance(db: Player360Database, squadIds: List<String>) {
        try {
            squadIds.forEach { pullSquad(db, it) }
        } catch (_: IOException) {
            // The marks are already saved on the server. The next run pulls them.
        }
    }

    private suspend fun pullConfig(db: Player360Database) {
        var merged = db.configCacheDao().get("config")?.json?.let {
            runCatching { json.decodeFromString<SyncConfigResponse>(it) }.getOrNull()
        }
        // An older app version drops settings it does not know, and an incremental pull would not resend them.
        val missingCounts = merged?.optionSets?.upserts.orEmpty()
            .any { set -> set.code == ATTENDANCE_STATUS_SET && set.items.any { it.countsTowardAttendance == null } }
        var since = if (missingCounts) null else db.syncMetaDao().get(KEY_CONFIG_CURSOR)
        do {
            val response = api.syncConfig(since)
            val body = response.body() ?: return
            if (!response.isSuccessful) return
            merged = mergeConfig(merged, body)
            db.configCacheDao().put(
                CachedConfigEntity("config", json.encodeToString(merged), json.encodeToString(merged.sports.ids)),
            )
            purgeConfigCollections(db, merged)
            db.syncMetaDao().put(SyncMetaEntity(KEY_CONFIG_CURSOR, body.serverTime))
            since = body.serverTime
            if (!body.hasMore) break
        } while (true)
    }

    private suspend fun pullSquad(db: Player360Database, squadId: String) {
        val cursorKey = "$KEY_SQUAD_CURSOR_PREFIX$squadId"
        var since = db.syncMetaDao().get(cursorKey)
        do {
            val response = api.syncSquad(squadId, since)
            val body = response.body() ?: return
            if (!response.isSuccessful) return
            applySquadPull(db, squadId, body)
            db.syncMetaDao().put(SyncMetaEntity(cursorKey, body.serverTime))
            since = body.serverTime
            if (!body.hasMore) break
        } while (true)
    }

    private suspend fun applySquadPull(db: Player360Database, squadId: String, body: SyncSquadResponse) {
        val canSeeMedical = medicalCache.canSeeMedical(featureAccess.current())
        db.playerCacheDao().upsertAll(
            body.players.upserts.map { incoming ->
                val player = if (canSeeMedical) incoming else incoming.copy(medicalNotes = null)
                CachedPlayerEntity(
                    id = player.id,
                    squadId = player.squadId ?: squadId,
                    json = json.encodeToString(player),
                    medical = canSeeMedical && !player.medicalNotes.isNullOrBlank(),
                    updatedAt = player.updatedAt,
                )
            },
        )
        purgeIds(body.players.ids, { db.playerCacheDao().clearSquad(squadId) }) {
            db.playerCacheDao().purgeMissingInSquad(squadId, it)
        }
        db.sessionCacheDao().upsertAll(
            body.trainingSessions.upserts.map { session ->
                CachedSessionEntity(
                    id = session.id,
                    squadId = session.squadId,
                    json = json.encodeToString(session),
                    startsAt = session.startsAt,
                )
            },
        )
        db.attendanceCacheDao().upsertAll(
            body.attendance.upserts.map { row ->
                CachedAttendanceEntity(
                    id = row.id,
                    sessionId = row.sessionId,
                    playerId = row.playerId,
                    json = json.encodeToString(row),
                )
            },
        )
        purgeIds(body.attendance.ids, { db.attendanceCacheDao().clearSquad(squadId) }) {
            db.attendanceCacheDao().purgeMissingInSquad(squadId, it)
        }
        purgeIds(body.trainingSessions.ids, { db.sessionCacheDao().clearSquad(squadId) }) {
            db.sessionCacheDao().purgeMissingInSquad(squadId, it)
        }
        db.attendanceCacheDao().purgeOrphaned()
        db.localAttendanceDao().purgeSettled(squadId)
        storeSquadCollection(db, squadId, "fixtures", body.fixtures)
        storeSquadCollection(db, squadId, "matchSquad", body.matchSquad)
        storeSquadCollection(db, squadId, "availability", body.availability)
        if (canSeeMedical) {
            storeSquadCollection(db, squadId, "injuries", body.injuries)
        } else {
            db.configCacheDao().deleteLike("squad:$squadId:injuries")
        }
    }

    private suspend fun purgeConfigCollections(db: Player360Database, config: SyncConfigResponse) {
        storeConfigCollection(db, "sports", config.sports)
        storeConfigCollection(db, "measurementUnits", config.measurementUnits)
        storeConfigCollection(db, "optionSets", config.optionSets)
        storeConfigCollection(db, "parameters", config.parameters)
        storeConfigCollection(db, "templates", config.templates)
        storeConfigCollection(db, "positions", config.positions)
        storeConfigCollection(db, "ageGroups", config.ageGroups)
        storeConfigCollection(db, "venues", config.venues)
    }

    private suspend inline fun <reified T> storeConfigCollection(db: Player360Database, name: String, delta: IdListDelta<T>) {
        db.configCacheDao().put(
            CachedConfigEntity(name, json.encodeToString(delta.upserts), json.encodeToString(delta.ids)),
        )
    }

    private suspend inline fun <reified T> storeSquadCollection(
        db: Player360Database,
        squadId: String,
        name: String,
        delta: IdListDelta<T>,
    ) {
        val key = "squad:$squadId:$name"
        val previous = db.configCacheDao().get(key)
        val previousItems = previous?.json?.let { blob ->
            runCatching { json.parseToJsonElement(blob).jsonArray }.getOrNull()
        }.orEmpty()
        val incomingItems = json.parseToJsonElement(json.encodeToString(delta.upserts)).jsonArray
        val allowed = delta.ids.toSet()
        val kept = linkedMapOf<String, kotlinx.serialization.json.JsonElement>()
        // ids is the complete current list, so rows missing from it are dropped.
        previousItems.forEach { element ->
            val id = element.jsonObject["id"]?.jsonPrimitive?.content ?: return@forEach
            if (id in allowed) kept[id] = element
        }
        incomingItems.forEach { element ->
            val id = element.jsonObject["id"]?.jsonPrimitive?.content ?: return@forEach
            if (id in allowed) kept[id] = element
        }
        db.configCacheDao().put(
            CachedConfigEntity(
                collection = key,
                json = json.encodeToString(JsonArray.serializer(), JsonArray(kept.values.toList())),
                idsJson = json.encodeToString(delta.ids),
            ),
        )
    }

    private suspend fun purgeIds(
        ids: List<String>,
        clear: suspend () -> Unit,
        purge: suspend (List<String>) -> Unit,
    ) {
        if (ids.isEmpty()) clear() else purge(ids)
    }

    private fun mergeConfig(previous: SyncConfigResponse?, incoming: SyncConfigResponse): SyncConfigResponse {
        if (previous == null) return incoming
        return incoming.copy(
            sports = mergeDelta(previous.sports, incoming.sports) { it.id },
            measurementUnits = mergeDelta(previous.measurementUnits, incoming.measurementUnits) { it.id },
            optionSets = mergeDelta(previous.optionSets, incoming.optionSets) { it.id },
            parameters = mergeDelta(previous.parameters, incoming.parameters) { it.id },
            templates = mergeDelta(previous.templates, incoming.templates) { it.id },
            positions = mergeDelta(previous.positions, incoming.positions) { it.id },
            ageGroups = mergeDelta(previous.ageGroups, incoming.ageGroups) { it.id },
            venues = mergeDelta(previous.venues, incoming.venues) { it.id },
        )
    }

    private fun <T> mergeDelta(previous: IdListDelta<T>, incoming: IdListDelta<T>, idOf: (T) -> String): IdListDelta<T> {
        val kept = previous.upserts.filter { idOf(it) in incoming.ids.toSet() }.associateBy(idOf).toMutableMap()
        incoming.upserts.forEach { kept[idOf(it)] = it }
        return IdListDelta(upserts = kept.values.toList(), ids = incoming.ids)
    }

    companion object {
        private const val TAG = "Player360Sync"
        const val KEY_CONFIG_CURSOR = "configCursor"
        const val KEY_SQUAD_CURSOR_PREFIX = "squadCursor:"
        const val KEY_POLICY_NORMAL = "offline.normalHours"
        const val KEY_POLICY_MEDICAL = "offline.medicalHours"
        const val MAX_BATCH = 100
    }
}

sealed class SyncRunResult {
    data object Skipped : SyncRunResult()
    data object Retry : SyncRunResult()
    data object Failed : SyncRunResult()
    data class Success(val submitted: Int) : SyncRunResult()
}

@Suppress("unused")
private val jsonObjectKeep: JsonObject? = null
