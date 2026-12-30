package com.clubviyo.player360.core.data.db

import android.database.sqlite.SQLiteFullException

object LocalSave {
    suspend fun <T> run(block: suspend () -> T): T {
        try {
            return block()
        } catch (error: SQLiteFullException) {
            throw IllegalStateException(
                "Storage is full. The recording was not saved. Existing unsent recordings were kept.",
                error,
            )
        }
    }
}
