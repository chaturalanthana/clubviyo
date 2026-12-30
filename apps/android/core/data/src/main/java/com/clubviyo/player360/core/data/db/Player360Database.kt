package com.clubviyo.player360.core.data.db

import androidx.room.Database
import androidx.room.RoomDatabase

@Database(
    entities = [
        SyncMetaEntity::class,
        CachedContextEntity::class,
        CachedPlayerEntity::class,
        CachedConfigEntity::class,
        OutboxEntity::class,
    ],
    version = 1,
    exportSchema = false,
)
abstract class Player360Database : RoomDatabase() {
    abstract fun syncMetaDao(): SyncMetaDao
    abstract fun contextDao(): ContextDao
    abstract fun playerCacheDao(): PlayerCacheDao
    abstract fun configCacheDao(): ConfigCacheDao
    abstract fun outboxDao(): OutboxDao
}
