package com.clubviyo.player360.core.data.db

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import kotlinx.coroutines.flow.Flow

@Dao
interface SyncMetaDao {
    @Query("SELECT value FROM sync_meta WHERE key = :key")
    suspend fun get(key: String): String?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun put(entity: SyncMetaEntity)

    @Query("SELECT `key` FROM sync_meta WHERE `key` LIKE :prefix || '%'")
    suspend fun keys(prefix: String): List<String>

    @Query("DELETE FROM sync_meta WHERE `key` = :key")
    suspend fun delete(key: String)
}

@Dao
interface ContextDao {
    @Query("SELECT * FROM cached_context WHERE id = 1")
    suspend fun get(): CachedContextEntity?

    @Query("SELECT * FROM cached_context WHERE id = 1")
    fun observe(): Flow<CachedContextEntity?>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun put(entity: CachedContextEntity)
}

@Dao
interface PlayerCacheDao {
    @Query("SELECT * FROM cached_players")
    suspend fun all(): List<CachedPlayerEntity>

    @Query("SELECT * FROM cached_players")
    fun observeAll(): Flow<List<CachedPlayerEntity>>

    @Query("SELECT * FROM cached_players WHERE squadId = :squadId")
    fun observeSquad(squadId: String): Flow<List<CachedPlayerEntity>>

    @Query("SELECT * FROM cached_players WHERE squadId = :squadId")
    suspend fun forSquad(squadId: String): List<CachedPlayerEntity>

    @Query("SELECT * FROM cached_players WHERE id = :id")
    suspend fun get(id: String): CachedPlayerEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertAll(rows: List<CachedPlayerEntity>)

    @Query("DELETE FROM cached_players WHERE id NOT IN (:ids)")
    suspend fun purgeMissing(ids: List<String>)

    @Query("DELETE FROM cached_players WHERE squadId = :squadId AND id NOT IN (:ids)")
    suspend fun purgeMissingInSquad(squadId: String, ids: List<String>)

    @Query("DELETE FROM cached_players WHERE squadId = :squadId")
    suspend fun clearSquad(squadId: String)

    @Query("DELETE FROM cached_players")
    suspend fun clear()
}

@Dao
interface ConfigCacheDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun put(entity: CachedConfigEntity)

    @Query("SELECT * FROM cached_config WHERE collection = :collection")
    suspend fun get(collection: String): CachedConfigEntity?

    @Query("SELECT * FROM cached_config WHERE collection = :collection")
    fun observe(collection: String): Flow<CachedConfigEntity?>

    @Query("SELECT * FROM cached_config WHERE collection LIKE :prefix || '%'")
    suspend fun listPrefix(prefix: String): List<CachedConfigEntity>

    @Query("SELECT * FROM cached_config WHERE collection LIKE :prefix || '%'")
    fun observePrefix(prefix: String): Flow<List<CachedConfigEntity>>

    @Query("DELETE FROM cached_config WHERE collection = :collection")
    suspend fun delete(collection: String)

    @Query("DELETE FROM cached_config WHERE collection LIKE :pattern")
    suspend fun deleteLike(pattern: String)
}

@Dao
interface SessionCacheDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertAll(rows: List<CachedSessionEntity>)

    @Query("SELECT * FROM cached_sessions WHERE squadId = :squadId ORDER BY startsAt DESC")
    fun observeSquad(squadId: String): Flow<List<CachedSessionEntity>>

    @Query("SELECT * FROM cached_sessions WHERE id = :id")
    suspend fun get(id: String): CachedSessionEntity?

    @Query("DELETE FROM cached_sessions WHERE squadId = :squadId AND id NOT IN (:ids)")
    suspend fun purgeMissingInSquad(squadId: String, ids: List<String>)

    @Query("DELETE FROM cached_sessions WHERE squadId = :squadId")
    suspend fun clearSquad(squadId: String)
}

@Dao
interface AttendanceCacheDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertAll(rows: List<CachedAttendanceEntity>)

    @Query("SELECT * FROM cached_attendance WHERE sessionId = :sessionId")
    fun observeSession(sessionId: String): Flow<List<CachedAttendanceEntity>>

    @Query("SELECT * FROM cached_attendance WHERE sessionId = :sessionId")
    suspend fun forSession(sessionId: String): List<CachedAttendanceEntity>

    @Query("SELECT * FROM cached_attendance")
    suspend fun all(): List<CachedAttendanceEntity>

    @Query("DELETE FROM cached_attendance WHERE sessionId = :sessionId AND id NOT IN (:ids)")
    suspend fun purgeMissingInSession(sessionId: String, ids: List<String>)

    @Query("DELETE FROM cached_attendance WHERE sessionId IN (SELECT id FROM cached_sessions WHERE squadId = :squadId) AND id NOT IN (:ids)")
    suspend fun purgeMissingInSquad(squadId: String, ids: List<String>)

    @Query("DELETE FROM cached_attendance WHERE sessionId IN (SELECT id FROM cached_sessions WHERE squadId = :squadId)")
    suspend fun clearSquad(squadId: String)

    @Query("DELETE FROM cached_attendance WHERE sessionId NOT IN (SELECT id FROM cached_sessions)")
    suspend fun purgeOrphaned()

    @Query("SELECT * FROM cached_attendance WHERE sessionId = :sessionId AND playerId = :playerId LIMIT 1")
    suspend fun forPlayer(sessionId: String, playerId: String): CachedAttendanceEntity?

    @Query("SELECT * FROM cached_attendance WHERE playerId = :playerId")
    suspend fun historyForPlayer(playerId: String): List<CachedAttendanceEntity>
}

@Dao
interface LocalAttendanceDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(row: LocalAttendanceEntity)

    @Query("SELECT * FROM local_attendance WHERE sessionId = :sessionId")
    fun observeSession(sessionId: String): Flow<List<LocalAttendanceEntity>>

    @Query("SELECT * FROM local_attendance WHERE sessionId = :sessionId")
    suspend fun forSession(sessionId: String): List<LocalAttendanceEntity>

    @Query("SELECT * FROM local_attendance WHERE pending = 1")
    fun observePending(): Flow<List<LocalAttendanceEntity>>

    @Query("SELECT * FROM local_attendance WHERE pending = 1")
    suspend fun pending(): List<LocalAttendanceEntity>

    @Query("SELECT * FROM local_attendance WHERE clientTransactionId = :id")
    suspend fun byTransaction(id: String): LocalAttendanceEntity?

    @Query("SELECT * FROM local_attendance WHERE conflictJson IS NOT NULL")
    fun observeConflicts(): Flow<List<LocalAttendanceEntity>>

    @Query("UPDATE local_attendance SET pending = 0, conflictJson = NULL WHERE clientTransactionId = :id")
    suspend fun markSettled(id: String)

    @Query("UPDATE local_attendance SET pending = 0, conflictJson = :conflictJson WHERE clientTransactionId = :id")
    suspend fun markConflict(id: String, conflictJson: String)

    @Query("DELETE FROM local_attendance WHERE squadId = :squadId AND pending = 0 AND conflictJson IS NULL")
    suspend fun purgeSettled(squadId: String)

    @Query("DELETE FROM local_attendance WHERE sessionId = :sessionId AND playerId = :playerId")
    suspend fun delete(sessionId: String, playerId: String)
}

@Dao
interface DashboardCacheDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun put(entity: CachedDashboardEntity)

    @Query("SELECT * FROM cached_dashboard WHERE squadId = :squadId")
    suspend fun get(squadId: String): CachedDashboardEntity?

    @Query("SELECT * FROM cached_dashboard WHERE squadId = :squadId")
    fun observe(squadId: String): Flow<CachedDashboardEntity?>

    @Query("DELETE FROM cached_dashboard WHERE squadId = :squadId")
    suspend fun delete(squadId: String)
}

@Dao
interface MatchEventCacheDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertAll(rows: List<CachedMatchEventEntity>)

    @Query("SELECT * FROM cached_match_events WHERE fixtureId = :fixtureId")
    fun observeFixture(fixtureId: String): Flow<List<CachedMatchEventEntity>>

    @Query("SELECT * FROM cached_match_events WHERE fixtureId = :fixtureId")
    suspend fun forFixture(fixtureId: String): List<CachedMatchEventEntity>

    @Query("DELETE FROM cached_match_events WHERE fixtureId = :fixtureId")
    suspend fun clearFixture(fixtureId: String)
}

@Dao
interface MatchRecorderCacheDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun put(entity: CachedMatchRecordersEntity)

    @Query("SELECT * FROM cached_match_recorders WHERE fixtureId = :fixtureId")
    fun observe(fixtureId: String): Flow<CachedMatchRecordersEntity?>

    @Query("SELECT * FROM cached_match_recorders WHERE fixtureId = :fixtureId")
    suspend fun get(fixtureId: String): CachedMatchRecordersEntity?
}

@Dao
interface LocalMatchEventDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(row: LocalMatchEventEntity)

    @Query("SELECT * FROM local_match_events WHERE fixtureId = :fixtureId ORDER BY createdAtEpochMs ASC")
    fun observeFixture(fixtureId: String): Flow<List<LocalMatchEventEntity>>

    @Query("SELECT * FROM local_match_events WHERE fixtureId = :fixtureId ORDER BY createdAtEpochMs ASC")
    suspend fun forFixture(fixtureId: String): List<LocalMatchEventEntity>

    @Query("SELECT * FROM local_match_events WHERE clientTransactionId = :id")
    suspend fun byTransaction(id: String): LocalMatchEventEntity?

    @Query("UPDATE local_match_events SET pending = 0, serverId = COALESCE(:serverId, serverId) WHERE clientTransactionId = :id")
    suspend fun markSettled(id: String, serverId: String?)
}

@Dao
interface OutboxDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(entity: OutboxEntity)

    @Query("SELECT * FROM outbox WHERE status IN ('pending', 'in_flight') ORDER BY createdAtEpochMs ASC, rowid ASC")
    suspend fun pending(): List<OutboxEntity>

    @Query("SELECT * FROM outbox ORDER BY createdAtEpochMs DESC")
    fun observeAll(): Flow<List<OutboxEntity>>

    @Query("SELECT COUNT(*) FROM outbox WHERE status IN ('pending', 'in_flight', 'rejected', 'conflict')")
    suspend fun unsentCount(): Int

    @Query("SELECT * FROM outbox WHERE clientTransactionId = :id")
    suspend fun get(id: String): OutboxEntity?

    @Query("SELECT * FROM outbox WHERE type = :type ORDER BY createdAtEpochMs DESC")
    suspend fun byType(type: String): List<OutboxEntity>

    @Query("UPDATE outbox SET status = :status, lastError = :error, serverResultJson = :result WHERE clientTransactionId = :id")
    suspend fun updateResult(id: String, status: String, error: String?, result: String?)

    @Query("UPDATE outbox SET status = 'pending' WHERE status = 'in_flight'")
    suspend fun resetInFlight()
}

@Dao
interface PerformanceCacheDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun put(entity: CachedPerformanceEntity)

    @Query("SELECT * FROM cached_performance WHERE playerId = :playerId")
    suspend fun get(playerId: String): CachedPerformanceEntity?

    @Query("SELECT * FROM cached_performance WHERE playerId = :playerId")
    fun observe(playerId: String): Flow<CachedPerformanceEntity?>

    @Query("SELECT * FROM cached_performance")
    suspend fun all(): List<CachedPerformanceEntity>

    @Query("DELETE FROM cached_performance WHERE playerId = :playerId")
    suspend fun delete(playerId: String)
}

@Dao
interface LocalAvailabilityDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(row: LocalAvailabilityEntity)

    @Query("SELECT * FROM local_availability WHERE playerId = :playerId")
    suspend fun get(playerId: String): LocalAvailabilityEntity?

    @Query("SELECT * FROM local_availability WHERE playerId = :playerId")
    fun observe(playerId: String): Flow<LocalAvailabilityEntity?>

    @Query("SELECT * FROM local_availability WHERE clientTransactionId = :id")
    suspend fun byTransaction(id: String): LocalAvailabilityEntity?

    @Query("UPDATE local_availability SET pending = 0, conflictJson = NULL WHERE clientTransactionId = :id")
    suspend fun markSettled(id: String)

    @Query("UPDATE local_availability SET pending = 0, conflictJson = :conflictJson WHERE clientTransactionId = :id")
    suspend fun markConflict(id: String, conflictJson: String)

    @Query("DELETE FROM local_availability WHERE squadId = :squadId AND pending = 0 AND conflictJson IS NULL")
    suspend fun purgeSettled(squadId: String)

    @Query("DELETE FROM local_availability WHERE playerId = :playerId")
    suspend fun delete(playerId: String)
}

@Dao
interface LocalInjuryDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(row: LocalInjuryEntity)

    @Query("SELECT * FROM local_injuries WHERE playerId = :playerId")
    fun observePlayer(playerId: String): Flow<List<LocalInjuryEntity>>

    @Query("SELECT * FROM local_injuries WHERE playerId = :playerId")
    suspend fun forPlayer(playerId: String): List<LocalInjuryEntity>

    @Query("SELECT * FROM local_injuries WHERE clientTransactionId = :id")
    suspend fun byTransaction(id: String): LocalInjuryEntity?

    @Query("UPDATE local_injuries SET pending = 0, conflictJson = NULL WHERE clientTransactionId = :id")
    suspend fun markSettled(id: String)

    @Query("UPDATE local_injuries SET pending = 0, conflictJson = :conflictJson WHERE clientTransactionId = :id")
    suspend fun markConflict(id: String, conflictJson: String)

    @Query("DELETE FROM local_injuries WHERE clientTransactionId = :id")
    suspend fun delete(id: String)

    @Query("DELETE FROM local_injuries WHERE pending = 0")
    suspend fun purgeSettled()

    @Query("DELETE FROM local_injuries WHERE squadId = :squadId AND pending = 0 AND conflictJson IS NULL")
    suspend fun purgeSettledInSquad(squadId: String)
}
