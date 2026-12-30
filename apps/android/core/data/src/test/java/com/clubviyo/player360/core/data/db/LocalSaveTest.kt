package com.clubviyo.player360.core.data.db

import android.database.sqlite.SQLiteFullException
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class LocalSaveTest {
    @Test
    fun storageFullDuringSaveKeepsTheFailureReadableAndDoesNotClaimSuccess() = runBlocking {
        val error = runCatching {
            LocalSave.run<Unit> { throw SQLiteFullException("database or disk is full") }
        }.exceptionOrNull()
        assertTrue(error is IllegalStateException)
        assertEquals(
            "Storage is full. The recording was not saved. Existing unsent recordings were kept.",
            error?.message,
        )
    }
}
