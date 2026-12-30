package com.clubviyo.player360.core.data.db

import androidx.room.Entity
import androidx.room.PrimaryKey

@Entity(tableName = "sync_meta")
data class SyncMetaEntity(
    @PrimaryKey val key: String,
    val value: String,
)

@Entity(tableName = "cached_context")
data class CachedContextEntity(
    @PrimaryKey val id: Int = 1,
    val json: String,
    val fetchedAtEpochMs: Long,
)

@Entity(tableName = "cached_players")
data class CachedPlayerEntity(
    @PrimaryKey val id: String,
    val squadId: String?,
    val json: String,
    val medical: Boolean,
    val updatedAt: String?,
)

@Entity(tableName = "cached_config")
data class CachedConfigEntity(
    @PrimaryKey val collection: String,
    val json: String,
    val idsJson: String,
)

@Entity(tableName = "outbox")
data class OutboxEntity(
    @PrimaryKey val clientTransactionId: String,
    val type: String,
    val occurredAt: String,
    val squadId: String?,
    val payloadJson: String,
    val containsMedical: Boolean,
    val status: String,
    val lastError: String?,
    val serverResultJson: String?,
    val createdAtEpochMs: Long,
)

object OutboxStatus {
    const val PENDING = "pending"
    const val IN_FLIGHT = "in_flight"
    const val APPLIED = "applied"
    const val DUPLICATE = "duplicate"
    const val REJECTED = "rejected"
    const val CONFLICT = "conflict"
}
