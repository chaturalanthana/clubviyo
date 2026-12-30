package com.clubviyo.player360.core.data.db

import android.content.Context
import androidx.room.Room
import com.clubviyo.player360.core.data.crypto.DatabaseKeyManager
import dagger.hilt.android.qualifiers.ApplicationContext
import javax.inject.Inject
import javax.inject.Singleton
import net.zetetic.database.sqlcipher.SupportOpenHelperFactory

@Singleton
class DatabaseProvider @Inject constructor(
    @ApplicationContext private val context: Context,
    private val keyManager: DatabaseKeyManager,
) {
    @Volatile
    private var current: Player360Database? = null

    @Volatile
    private var currentPartition: String? = null

    fun open(userId: String, clubId: String): Player360Database {
        val partition = partitionKey(userId, clubId)
        synchronized(this) {
            if (current != null && currentPartition == partition) {
                return current!!
            }
            current?.close()
            System.loadLibrary("sqlcipher")
            val passphrase = keyManager.passphraseFor(userId, clubId)
            val factory = SupportOpenHelperFactory(passphrase)
            val db = Room.databaseBuilder(
                context,
                Player360Database::class.java,
                databaseFileName(userId, clubId),
            )
                .openHelperFactory(factory)
                .fallbackToDestructiveMigration(dropAllTables = true)
                .build()
            current = db
            currentPartition = partition
            return db
        }
    }

    fun currentOrNull(): Player360Database? = current

    fun close() {
        synchronized(this) {
            current?.close()
            current = null
            currentPartition = null
        }
    }

    companion object {
        fun partitionKey(userId: String, clubId: String) = "$userId::$clubId"

        fun databaseFileName(userId: String, clubId: String) =
            "player360_${userId}_$clubId.db"
    }
}
