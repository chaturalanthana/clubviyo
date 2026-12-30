package com.clubviyo.player360.core.data.sync

import android.os.SystemClock
import android.util.Log
import androidx.room.withTransaction
import com.clubviyo.player360.core.data.api.ApiErrorBody
import com.clubviyo.player360.core.data.api.ClientTransactionDto
import com.clubviyo.player360.core.data.api.IdListDelta
import com.clubviyo.player360.core.data.api.MeContextResponse
import com.clubviyo.player360.core.data.api.Player360Api
import com.clubviyo.player360.core.data.api.ServerUnavailableException
import com.clubviyo.player360.core.data.api.SyncConfigResponse
import com.clubviyo.player360.core.data.api.SyncSquadResponse
import com.clubviyo.player360.core.data.api.SyncTransactionsRequest
import com.clubviyo.player360.core.data.api.TransactionConflictDto
import com.clubviyo.player360.core.data.api.TransactionResultDto
import com.clubviyo.player360.core.data.api.TransactionStatus
import com.clubviyo.player360.core.data.api.isTemporaryServerError
import com.clubviyo.player360.core.data.auth.SessionStore
import com.clubviyo.player360.core.data.db.CachedAttendanceEntity
import com.clubviyo.player360.core.data.db.CachedConfigEntity
import com.clubviyo.player360.core.data.db.CachedContextEntity
import com.clubviyo.player360.core.data.db.CachedPlayerEntity
import com.clubviyo.player360.core.data.db.CachedSessionEntity
import com.clubviyo.player360.core.data.db.DatabaseProvider
import com.clubviyo.player360.core.data.db.OutboxEntity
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
import retrofit2.Response

@Singleton
class SyncEngine @Inject constructor(
    private val api: Player360Api,
    private val sessionStore: SessionStore,
    private val databaseProvider: DatabaseProvider,
    private val json: Json,
    private val medicalCache: MedicalCache,
    private val featureAccess: FeatureAccess,
    private val syncScheduler: SyncScheduler,
) {
    /** Ordered from best to worst. */
    private enum class Outcome { OK, OFFLINE, SERVER_ERROR, FAILED, SIGN_IN_EXPIRED }

    private val _problem = MutableStateFlow<SyncProblem?>(null)

    @Volatile private var serverErrorsSince: Long? = null

    /** What the coach needs to know about sync, until a later run succeeds. */
    val problem: StateFlow<SyncProblem?> = _problem

    suspend fun syncOnce(): SyncRunResult {
        val result = try {
            run()
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (error: Exception) {
            logFailure(error)
            SyncRunResult.Failed
        }
        report(result)
        // Runs started by a screen have no worker to repeat them.
        if (result == SyncRunResult.Retry || result == SyncRunResult.ServerError) syncScheduler.enqueueNow()
        return result
    }

    /** For sign-out, so the next user does not see the last one's problem. */
    fun clearProblem() {
        serverErrorsSince = null
        _problem.value = null
    }

    private fun report(result: SyncRunResult) {
        when (result) {
            is SyncRunResult.Success -> clearProblem()
            SyncRunResult.Failed -> _problem.value = SyncProblem.FAILED
            SyncRunResult.SignInExpired -> _problem.value = SyncProblem.SIGN_IN_EXPIRED
            SyncRunResult.ServerError -> {
                // Several screens can sync within a second, so elapsed time decides, not the number of runs.
                val now = SystemClock.elapsedRealtime()
                val since = serverErrorsSince ?: now.also { serverErrorsSince = it }
                if (now - since >= SERVER_ERROR_GRACE_MS) _problem.value = SyncProblem.SERVER_ERROR
            }
            SyncRunResult.Retry, SyncRunResult.Skipped -> Unit
        }
    }

    private suspend fun run(): SyncRunResult {
        val snap = sessionStore.snapshot()
        val user = snap.user ?: return SyncRunResult.Skipped
        val tenantId = snap.tenantId ?: return SyncRunResult.Skipped
        val db = databaseProvider.open(user.id, tenantId)
        db.outboxDao().resetInFlight()

        val pulled = pullAll(db)
        medicalCache.enforce(db, medicalCache.canSeeMedical(featureAccess.current()))
        if (pulled == Outcome.SIGN_IN_EXPIRED) return SyncRunResult.SignInExpired

        // A failed pull does not hold back recordings.
        val pending = db.outboxDao().pending()
        val pushed = attempt { push(db, pending) }
        var outcome = maxOf(pulled, pushed)
        if (pushed == Outcome.OK && pending.isNotEmpty()) {
            sessionStore.markServerCheck(System.currentTimeMillis())
            outcome = maxOf(outcome, refreshPushed(db, pending))
        }
        return when (outcome) {
            Outcome.OK -> SyncRunResult.Success(pending.size)
            Outcome.OFFLINE -> SyncRunResult.Retry
            Outcome.SERVER_ERROR -> SyncRunResult.ServerError
            Outcome.FAILED -> SyncRunResult.Failed
            Outcome.SIGN_IN_EXPIRED -> SyncRunResult.SignInExpired
        }
    }

    private suspend fun pullAll(db: Player360Database): Outcome {
        var squadIds = emptyList<String>()
        val context = attempt {
            val response = api.context()
            response.body()?.let { squadIds = storeContext(db, it) }
            outcomeOf(response)
        }
        if (context != Outcome.OK) return context
        return pullEach(listOf<suspend () -> Outcome>({ pullConfig(db) }) + squadIds.map { id -> { pullSquad(db, id) } })
    }

    /** Runs every pull and returns the worst outcome. Stops early when the rest could not succeed either. */
    private suspend fun pullEach(pulls: List<suspend () -> Outcome>): Outcome {
        var worst = Outcome.OK
        for (pull in pulls) {
            val outcome = attempt(pull)
            worst = maxOf(worst, outcome)
            if (outcome == Outcome.OFFLINE || outcome == Outcome.SIGN_IN_EXPIRED) break
        }
        return worst
    }

    private suspend fun storeContext(db: Player360Database, context: MeContextResponse): List<String> {
        val now = System.currentTimeMillis()
        db.contextDao().put(CachedContextEntity(json = json.encodeToString(context), fetchedAtEpochMs = now))
        sessionStore.markServerCheck(now)
        db.syncMetaDao().put(SyncMetaEntity(KEY_POLICY_NORMAL, context.offlinePolicy.normalAccessHours.toString()))
        db.syncMetaDao().put(SyncMetaEntity(KEY_POLICY_MEDICAL, context.offlinePolicy.medicalAccessHours.toString()))
        val squadIds = context.squads.map { it.id }
        db.syncMetaDao().keys(KEY_SQUAD_CURSOR_PREFIX)
            .map { it.removePrefix(KEY_SQUAD_CURSOR_PREFIX) }
            .filter { it !in squadIds }
            .forEach { removeSquad(db, it) }
        return squadIds
    }

    private suspend fun push(db: Player360Database, pending: List<OutboxEntity>): Outcome {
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
            } catch (error: IOException) {
                keepPending(db, chunk)
                throw error
            }
            val outcome = outcomeOf(response)
            if (outcome != Outcome.OK) {
                keepPending(db, chunk)
                return outcome
            }
            applyResults(db, response.body()!!.results)
        }
        return Outcome.OK
    }

    private suspend fun keepPending(db: Player360Database, rows: List<OutboxEntity>) {
        rows.forEach { row ->
            db.outboxDao().updateResult(row.clientTransactionId, OutboxStatus.PENDING, "Network or server error", null)
        }
    }

    private suspend fun attempt(step: suspend () -> Outcome): Outcome = try {
        step()
    } catch (cancelled: CancellationException) {
        throw cancelled
    } catch (_: ServerUnavailableException) {
        Outcome.SERVER_ERROR
    } catch (_: IOException) {
        Outcome.OFFLINE
    } catch (error: Exception) {
        logFailure(error)
        Outcome.FAILED
    }

    private fun outcomeOf(response: Response<*>): Outcome {
        if (response.isSuccessful && response.body() != null) return Outcome.OK
        Log.w(TAG, "Sync request failed: HTTP ${response.code()}")
        return when {
            response.code() == 401 -> Outcome.SIGN_IN_EXPIRED
            isTemporaryServerError(response.code()) -> Outcome.SERVER_ERROR
            else -> Outcome.FAILED
        }
    }

    /** Only the type is logged. Serialization messages quote the data they failed on. */
    private fun logFailure(error: Exception) {
        Log.e(TAG, "Sync failed: ${error.javaClass.name}")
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

    /** The pull at the start of the run predates the push, so cached records would lag what was just saved. */
    private suspend fun refreshPushed(db: Player360Database, pushed: List<OutboxEntity>): Outcome =
        pullEach(
            pushed.filter { it.type in EDITABLE_TYPES }
                .mapNotNull { it.squadId }
                .distinct()
                .map { id -> { pullSquad(db, id) } },
        )

    private suspend fun pullConfig(db: Player360Database): Outcome {
        var merged = db.configCacheDao().get("config")?.json?.let {
            runCatching { json.decodeFromString<SyncConfigResponse>(it) }.getOrNull()
        }
        // An older app version drops settings it does not know, and an incremental pull would not resend them.
        val missingCounts = merged?.optionSets?.upserts.orEmpty()
            .any { set -> set.code == ATTENDANCE_STATUS_SET && set.items.any { it.countsTowardAttendance == null } }
        var since = if (missingCounts) null else db.syncMetaDao().get(KEY_CONFIG_CURSOR)
        do {
            val response = api.syncConfig(since)
            val outcome = outcomeOf(response)
            if (outcome != Outcome.OK) return outcome
            val body = response.body()!!
            merged = mergeConfig(merged, body)
            db.configCacheDao().put(
                CachedConfigEntity("config", json.encodeToString(merged), json.encodeToString(merged.sports.ids)),
            )
            purgeConfigCollections(db, merged)
            db.syncMetaDao().put(SyncMetaEntity(KEY_CONFIG_CURSOR, body.serverTime))
            since = body.serverTime
            if (!body.hasMore) return Outcome.OK
        } while (true)
    }

    private suspend fun pullSquad(db: Player360Database, squadId: String): Outcome {
        val cursorKey = "$KEY_SQUAD_CURSOR_PREFIX$squadId"
        var since = db.syncMetaDao().get(cursorKey)
        do {
            val response = api.syncSquad(squadId, since)
            if (isAccessRemoved(response)) {
                removeSquad(db, squadId)
                return Outcome.OK
            }
            val outcome = outcomeOf(response)
            if (outcome != Outcome.OK) return outcome
            val body = response.body()!!
            applySquadPull(db, squadId, body)
            db.syncMetaDao().put(SyncMetaEntity(cursorKey, body.serverTime))
            since = body.serverTime
            if (!body.hasMore) return Outcome.OK
        } while (true)
    }

    /** The API's own error code is required, so a proxy or a wrong address cannot clear the cache. */
    private fun isAccessRemoved(response: Response<*>): Boolean {
        if (response.code() != 403 && response.code() != 404) return false
        val code = runCatching { json.decodeFromString<ApiErrorBody>(response.errorBody()!!.string()).code }.getOrNull()
        return code == "NOT_FOUND" || code == "FORBIDDEN"
    }

    /** Removes what was downloaded for the squad. Unsent and conflicting recordings stay, and so does the outbox. */
    private suspend fun removeSquad(db: Player360Database, squadId: String) = db.withTransaction {
        db.playerCacheDao().forSquad(squadId).forEach { db.performanceCacheDao().delete(it.id) }
        db.playerCacheDao().clearSquad(squadId)
        db.attendanceCacheDao().clearSquad(squadId)
        db.sessionCacheDao().clearSquad(squadId)
        db.dashboardCacheDao().delete(squadId)
        db.configCacheDao().deleteLike("squad:$squadId:%")
        db.localAttendanceDao().purgeSettled(squadId)
        db.localAvailabilityDao().purgeSettled(squadId)
        db.localInjuryDao().purgeSettledInSquad(squadId)
        db.syncMetaDao().delete("$KEY_SQUAD_CURSOR_PREFIX$squadId")
        db.contextDao().get()?.let { cached ->
            val context = json.decodeFromString<MeContextResponse>(cached.json)
            val squads = context.squads.filter { it.id != squadId }
            db.contextDao().put(cached.copy(json = json.encodeToString(context.copy(squads = squads))))
        }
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
        db.localAvailabilityDao().purgeSettled(squadId)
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
        private val EDITABLE_TYPES = setOf("attendance.upsert", "availability.upsert", "injury.upsert")
        const val KEY_CONFIG_CURSOR = "configCursor"
        const val KEY_SQUAD_CURSOR_PREFIX = "squadCursor:"
        const val KEY_POLICY_NORMAL = "offline.normalHours"
        const val KEY_POLICY_MEDICAL = "offline.medicalHours"
        const val MAX_BATCH = 100
        const val SERVER_ERROR_GRACE_MS = 60_000L
    }
}

enum class SyncProblem { SERVER_ERROR, SIGN_IN_EXPIRED, FAILED }

sealed class SyncRunResult {
    data object Skipped : SyncRunResult()

    /** No connection. */
    data object Retry : SyncRunResult()

    /** The server had a temporary error. */
    data object ServerError : SyncRunResult()
    data object SignInExpired : SyncRunResult()
    data object Failed : SyncRunResult()
    data class Success(val submitted: Int) : SyncRunResult()
}

@Suppress("unused")
private val jsonObjectKeep: JsonObject? = null
