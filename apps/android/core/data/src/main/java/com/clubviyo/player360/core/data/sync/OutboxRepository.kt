package com.clubviyo.player360.core.data.sync

import com.clubviyo.player360.core.data.db.DatabaseProvider
import com.clubviyo.player360.core.data.db.OutboxEntity
import com.clubviyo.player360.core.data.db.OutboxStatus
import java.time.Instant
import java.util.UUID
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject

@Singleton
class OutboxRepository @Inject constructor(
    private val databaseProvider: DatabaseProvider,
    private val json: Json,
    private val syncScheduler: SyncScheduler,
) {
    suspend fun enqueue(
        type: String,
        payload: JsonObject,
        squadId: String? = null,
        containsMedical: Boolean = false,
        clientTransactionId: String = UUID.randomUUID().toString(),
        occurredAt: String = Instant.now().toString(),
    ): String {
        val db = databaseProvider.currentOrNull()
            ?: error("Open a user/club database before recording work.")
        db.outboxDao().upsert(
            OutboxEntity(
                clientTransactionId = clientTransactionId,
                type = type,
                occurredAt = occurredAt,
                squadId = squadId,
                payloadJson = json.encodeToString(JsonObject.serializer(), payload),
                containsMedical = containsMedical,
                status = OutboxStatus.PENDING,
                lastError = null,
                serverResultJson = null,
                createdAtEpochMs = System.currentTimeMillis(),
            ),
        )
        syncScheduler.enqueueNow()
        return clientTransactionId
    }

    suspend fun unsentCount(): Int =
        databaseProvider.currentOrNull()?.outboxDao()?.unsentCount() ?: 0

    fun observe(): Flow<List<OutboxEntity>> =
        databaseProvider.currentOrNull()?.outboxDao()?.observeAll() ?: emptyFlow()
}
