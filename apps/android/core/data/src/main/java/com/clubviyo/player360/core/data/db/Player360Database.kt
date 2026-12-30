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
        CachedSessionEntity::class,
        CachedAttendanceEntity::class,
        LocalAttendanceEntity::class,
        CachedDashboardEntity::class,
        CachedPerformanceEntity::class,
        LocalAvailabilityEntity::class,
        LocalInjuryEntity::class,
    ],
    version = 3,
    exportSchema = false,
)
abstract class Player360Database : RoomDatabase() {
    abstract fun syncMetaDao(): SyncMetaDao
    abstract fun contextDao(): ContextDao
    abstract fun playerCacheDao(): PlayerCacheDao
    abstract fun configCacheDao(): ConfigCacheDao
    abstract fun outboxDao(): OutboxDao
    abstract fun sessionCacheDao(): SessionCacheDao
    abstract fun attendanceCacheDao(): AttendanceCacheDao
    abstract fun localAttendanceDao(): LocalAttendanceDao
    abstract fun dashboardCacheDao(): DashboardCacheDao
    abstract fun performanceCacheDao(): PerformanceCacheDao
    abstract fun localAvailabilityDao(): LocalAvailabilityDao
    abstract fun localInjuryDao(): LocalInjuryDao
}
