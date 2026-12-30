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
}

@Dao
interface ContextDao {
    @Query("SELECT * FROM cached_context WHERE id = 1")
    suspend fun get(): CachedContextEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun put(entity: CachedContextEntity)
}

@Dao
interface PlayerCacheDao {
    @Query("SELECT * FROM cached_players")
    suspend fun all(): List<CachedPlayerEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertAll(rows: List<CachedPlayerEntity>)

    @Query("DELETE FROM cached_players WHERE id NOT IN (:ids)")
    suspend fun purgeMissing(ids: List<String>)

    @Query("DELETE FROM cached_players")
    suspend fun clear()
}

@Dao
interface ConfigCacheDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun put(entity: CachedConfigEntity)

    @Query("SELECT * FROM cached_config WHERE collection = :collection")
    suspend fun get(collection: String): CachedConfigEntity?
}

@Dao
interface OutboxDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(entity: OutboxEntity)

    @Query("SELECT * FROM outbox WHERE status IN ('pending', 'in_flight') ORDER BY createdAtEpochMs ASC")
    suspend fun pending(): List<OutboxEntity>

    @Query("SELECT * FROM outbox ORDER BY createdAtEpochMs DESC")
    fun observeAll(): Flow<List<OutboxEntity>>

    @Query("SELECT COUNT(*) FROM outbox WHERE status IN ('pending', 'in_flight', 'rejected', 'conflict')")
    suspend fun unsentCount(): Int

    @Query("SELECT * FROM outbox WHERE clientTransactionId = :id")
    suspend fun get(id: String): OutboxEntity?

    @Query("UPDATE outbox SET status = :status, lastError = :error, serverResultJson = :result WHERE clientTransactionId = :id")
    suspend fun updateResult(id: String, status: String, error: String?, result: String?)

    @Query("UPDATE outbox SET status = 'pending' WHERE status = 'in_flight'")
    suspend fun resetInFlight()
}
