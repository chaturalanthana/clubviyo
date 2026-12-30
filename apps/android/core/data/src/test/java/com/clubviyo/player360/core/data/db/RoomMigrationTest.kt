package com.clubviyo.player360.core.data.db

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import java.io.File
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class RoomMigrationTest {
    @Test
    fun migrationFromVersion4KeepsOutboxRows() = runBlocking {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val file = context.getDatabasePath("migration-outbox.db")
        file.parentFile?.mkdirs()
        if (file.exists()) file.delete()

        createVersion4Database(file)
        insertOutbox(file, "tx-keep-1")

        val room = Room.databaseBuilder(context, Player360Database::class.java, file.absolutePath)
            .addMigrations(*Player360Migrations.ALL)
            .allowMainThreadQueries()
            .build()
        val pending = room.outboxDao().pending()
        assertEquals(1, pending.size)
        assertEquals("tx-keep-1", pending.single().clientTransactionId)
        assertEquals("match.event", pending.single().type)
        room.close()
    }

    @Test
    fun missingMigrationDoesNotWipeOutbox() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val file = context.getDatabasePath("migration-missing.db")
        file.parentFile?.mkdirs()
        if (file.exists()) file.delete()
        createVersion4Database(file)
        insertOutbox(file, "tx-keep-2")

        val thrown = runCatching {
            Room.databaseBuilder(context, Player360Database::class.java, file.absolutePath)
                .allowMainThreadQueries()
                .build()
                .openHelper
                .writableDatabase
        }.exceptionOrNull()
        assertTrue(thrown != null)

        val sqlite = android.database.sqlite.SQLiteDatabase.openDatabase(
            file.path,
            null,
            android.database.sqlite.SQLiteDatabase.OPEN_READONLY,
        )
        sqlite.rawQuery("SELECT clientTransactionId FROM outbox", null).use { cursor ->
            assertTrue(cursor.moveToFirst())
            assertEquals("tx-keep-2", cursor.getString(0))
        }
        sqlite.close()
    }

    @Test
    fun databaseProviderDoesNotUseDestructiveFallback() {
        val source = File("src/main/java/com/clubviyo/player360/core/data/db/DatabaseProvider.kt").readText()
        assertFalse(source.contains("fallbackToDestructiveMigration"))
        assertTrue(source.contains("addMigrations"))
    }

    private fun createVersion4Database(file: File) {
        val schemaFile = File("schemas/com.clubviyo.player360.core.data.db.Player360Database/4.json")
        val schema = JSONObject(schemaFile.readText()).getJSONObject("database")
        val sqlite = android.database.sqlite.SQLiteDatabase.openOrCreateDatabase(file, null)
        val entities = schema.getJSONArray("entities")
        for (index in 0 until entities.length()) {
            val entity = entities.getJSONObject(index)
            sqlite.execSQL(entity.getString("createSql").replace("\${TABLE_NAME}", entity.getString("tableName")))
        }
        val setup = schema.getJSONArray("setupQueries")
        for (index in 0 until setup.length()) {
            sqlite.execSQL(setup.getString(index))
        }
        sqlite.version = 4
        sqlite.close()
    }

    private fun insertOutbox(file: File, id: String) {
        val sqlite = android.database.sqlite.SQLiteDatabase.openDatabase(
            file.path,
            null,
            android.database.sqlite.SQLiteDatabase.OPEN_READWRITE,
        )
        sqlite.execSQL(
            """
            INSERT INTO outbox (
              clientTransactionId, type, occurredAt, squadId, payloadJson,
              containsMedical, status, lastError, serverResultJson, createdAtEpochMs
            ) VALUES (?, 'match.event', '2026-12-30T10:00:00Z', 'squad-1', '{}', 0, 'pending', NULL, NULL, 1)
            """.trimIndent(),
            arrayOf(id),
        )
        sqlite.close()
    }
}
