package com.clubviyo.player360.core.data.db

import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase

object Player360Migrations {
    /**
     * Version 5 keeps every version 4 table, including the outbox.
     * The bump exists so an upgrade runs this explicit migration instead of
     * wiping unsent recordings.
     */
    val MIGRATION_4_5 = object : Migration(4, 5) {
        override fun migrate(db: SupportSQLiteDatabase) {
            // Schema is unchanged. Opening the database must not drop tables.
        }
    }

    val ALL = arrayOf(MIGRATION_4_5)
}
