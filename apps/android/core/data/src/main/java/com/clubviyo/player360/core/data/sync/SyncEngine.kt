package com.clubviyo.player360.core.data.sync

import com.clubviyo.player360.core.data.api.ClientTransactionDto
import com.clubviyo.player360.core.data.api.Player360Api
import com.clubviyo.player360.core.data.api.SyncTransactionsRequest
import com.clubviyo.player360.core.data.api.TransactionResultDto
import com.clubviyo.player360.core.data.api.TransactionStatus
import com.clubviyo.player360.core.data.auth.SessionStore
import com.clubviyo.player360.core.data.db.CachedConfigEntity
import com.clubviyo.player360.core.data.db.CachedContextEntity
import com.clubviyo.player360.core.data.db.CachedPlayerEntity
import com.clubviyo.player360.core.data.db.DatabaseProvider
import com.clubviyo.player360.core.data.db.OutboxStatus
import com.clubviyo.player360.core.data.db.SyncMetaEntity
import com.clubviyo.player360.core.data.offline.OfflineAccessPolicy
import com.clubviyo.player360.core.data.offline.OfflinePolicy
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject

@Singleton
class SyncEngine @Inject constructor(
    private val api: Player360Api,
    private val sessionStore: SessionStore,
    private val databaseProvider: DatabaseProvider,
    private val json: Json,
) {
    suspend fun syncOnce(): SyncRunResult {
        val snap = sessionStore.snapshot()
        val user = snap.user ?: return SyncRunResult.Skipped
        val tenantId = snap.tenantId ?: return SyncRunResult.Skipped
        val db = databaseProvider.open(user.id, tenantId)
        db.outboxDao().resetInFlight()

        val contextResponse = api.context()
        if (contextResponse.isSuccessful && contextResponse.body() != null) {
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
        }

        val pending = db.outboxDao().pending()
        if (pending.isEmpty()) return SyncRunResult.Success(0)

        pending.forEach { row ->
            db.outboxDao().updateResult(row.clientTransactionId, OutboxStatus.IN_FLIGHT, null, row.serverResultJson)
        }

        val request = SyncTransactionsRequest(
            transactions = pending.map { row ->
                ClientTransactionDto(
                    clientTransactionId = row.clientTransactionId,
                    type = row.type,
                    occurredAt = row.occurredAt,
                    squadId = row.squadId,
                    payload = json.parseToJsonElement(row.payloadJson).jsonObject,
                )
            },
        )
        val response = api.syncTransactions(request)
        if (!response.isSuccessful || response.body() == null) {
            pending.forEach { row ->
                db.outboxDao().updateResult(row.clientTransactionId, OutboxStatus.PENDING, "Network or server error", null)
            }
            return SyncRunResult.Retry
        }
        applyResults(db, response.body()!!.results)
        sessionStore.markServerCheck(System.currentTimeMillis())
        return SyncRunResult.Success(pending.size)
    }

    suspend fun applyResults(
        db: com.clubviyo.player360.core.data.db.Player360Database,
        results: List<TransactionResultDto>,
    ) {
        results.forEach { result ->
            val status = when (result.status) {
                TransactionStatus.APPLIED -> OutboxStatus.APPLIED
                TransactionStatus.DUPLICATE -> OutboxStatus.DUPLICATE
                TransactionStatus.REJECTED -> OutboxStatus.REJECTED
                TransactionStatus.CONFLICT -> OutboxStatus.CONFLICT
                else -> OutboxStatus.PENDING
            }
            db.outboxDao().updateResult(
                id = result.clientTransactionId,
                status = status,
                error = result.error?.message ?: result.conflict?.reason,
                result = json.encodeToString(TransactionResultDto.serializer(), result),
            )
        }
    }

    fun currentOfflineAccess(nowEpochMs: Long = System.currentTimeMillis()) =
        OfflineAccessPolicy.evaluate(
            lastServerCheckEpochMs = sessionStore.snapshot().lastServerCheckEpochMs,
            nowEpochMs = nowEpochMs,
            policy = OfflinePolicy(),
        )

    private suspend fun pullConfig(db: com.clubviyo.player360.core.data.db.Player360Database) {
        val since = db.syncMetaDao().get(KEY_CONFIG_CURSOR)
        val response = api.syncConfig(since)
        val body = response.body() ?: return
        if (!response.isSuccessful) return
        db.configCacheDao().put(
            CachedConfigEntity("config", json.encodeToString(body), json.encodeToString(body.sports.ids)),
        )
        body.nextCursor?.let { db.syncMetaDao().put(SyncMetaEntity(KEY_CONFIG_CURSOR, it)) }
    }

    private suspend fun pullSquad(db: com.clubviyo.player360.core.data.db.Player360Database, squadId: String) {
        val cursorKey = "$KEY_SQUAD_CURSOR_PREFIX$squadId"
        val since = db.syncMetaDao().get(cursorKey)
        val response = api.syncSquad(squadId, since)
        val body = response.body() ?: return
        if (!response.isSuccessful) return
        db.playerCacheDao().upsertAll(
            body.players.upserts.map { player ->
                CachedPlayerEntity(
                    id = player.id,
                    squadId = player.squadId,
                    json = json.encodeToString(player),
                    medical = !player.medicalNotes.isNullOrBlank(),
                    updatedAt = player.updatedAt,
                )
            },
        )
        if (body.players.ids.isNotEmpty()) {
            db.playerCacheDao().purgeMissing(body.players.ids)
        }
        body.nextCursor?.let { db.syncMetaDao().put(SyncMetaEntity(cursorKey, it)) }
    }

    companion object {
        const val KEY_CONFIG_CURSOR = "configCursor"
        const val KEY_SQUAD_CURSOR_PREFIX = "squadCursor:"
        const val KEY_POLICY_NORMAL = "offline.normalHours"
        const val KEY_POLICY_MEDICAL = "offline.medicalHours"
    }
}

sealed class SyncRunResult {
    data object Skipped : SyncRunResult()
    data object Retry : SyncRunResult()
    data class Success(val submitted: Int) : SyncRunResult()
}

@Suppress("unused")
private val jsonObjectKeep: JsonObject? = null
