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

@Entity(tableName = "cached_sessions")
data class CachedSessionEntity(
    @PrimaryKey val id: String,
    val squadId: String,
    val json: String,
    val startsAt: String,
)

@Entity(tableName = "cached_attendance")
data class CachedAttendanceEntity(
    @PrimaryKey val id: String,
    val sessionId: String,
    val playerId: String,
    val json: String,
)

@Entity(
    tableName = "local_attendance",
    primaryKeys = ["sessionId", "playerId"],
)
data class LocalAttendanceEntity(
    val sessionId: String,
    val playerId: String,
    val squadId: String,
    val status: String,
    val remarks: String?,
    val clientTransactionId: String,
    val pending: Boolean,
    val conflictJson: String?,
    val updatedAtEpochMs: Long,
)

@Entity(tableName = "cached_dashboard")
data class CachedDashboardEntity(
    @PrimaryKey val squadId: String,
    val json: String,
    val fetchedAtEpochMs: Long,
)

@Entity(tableName = "cached_performance")
data class CachedPerformanceEntity(
    @PrimaryKey val playerId: String,
    val json: String,
    val fetchedAtEpochMs: Long,
)

@Entity(tableName = "local_availability")
data class LocalAvailabilityEntity(
    @PrimaryKey val playerId: String,
    val squadId: String?,
    val status: String,
    val effectiveOn: String,
    val notes: String?,
    val serverId: String?,
    val expectedUpdatedAt: String?,
    val clientTransactionId: String,
    val pending: Boolean,
    val conflictJson: String?,
    val updatedAtEpochMs: Long,
)

@Entity(tableName = "local_injuries")
data class LocalInjuryEntity(
    @PrimaryKey val clientTransactionId: String,
    val playerId: String,
    val squadId: String?,
    val injuryId: String?,
    val occurredOn: String,
    val severity: String,
    val notes: String?,
    val status: String,
    val expectedUpdatedAt: String?,
    val pending: Boolean,
    val conflictJson: String?,
    val updatedAtEpochMs: Long,
)

object OutboxStatus {
    const val PENDING = "pending"
    const val IN_FLIGHT = "in_flight"
    const val APPLIED = "applied"
    const val DUPLICATE = "duplicate"
    const val REJECTED = "rejected"
    const val CONFLICT = "conflict"
}
