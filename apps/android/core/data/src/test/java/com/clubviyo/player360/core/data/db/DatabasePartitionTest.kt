package com.clubviyo.player360.core.data.db

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Test

class DatabasePartitionTest {
    @Test
    fun partitionsByUserAndClub() {
        val a = DatabaseProvider.databaseFileName("user-a", "club-1")
        val b = DatabaseProvider.databaseFileName("user-a", "club-2")
        val c = DatabaseProvider.databaseFileName("user-b", "club-1")
        assertEquals("player360_user-a_club-1.db", a)
        assertNotEquals(a, b)
        assertNotEquals(a, c)
    }
}
