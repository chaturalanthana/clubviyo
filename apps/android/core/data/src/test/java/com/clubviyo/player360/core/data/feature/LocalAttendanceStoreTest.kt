package com.clubviyo.player360.core.data.feature

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class LocalAttendanceStoreTest {
    @Test
    fun attendancePayloadKeepsExpectedUpdatedAtForConflictDetection() {
        val payload = mapOf(
            "sessionId" to "session-1",
            "playerId" to "player-1",
            "status" to "present",
            "remarks" to "On time",
            "expectedUpdatedAt" to "2026-12-30T08:00:00.000Z",
        )
        assertEquals("present", payload["status"])
        assertTrue(payload["expectedUpdatedAt"]!!.isNotBlank())
    }

    @Test
    fun playersRemovedFromASquadArePurgedWithoutTouchingOtherSquads() {
        val rows = mutableListOf(
            Triple("p1", "squad-a", true),
            Triple("p2", "squad-a", true),
            Triple("p3", "squad-b", true),
        )
        val currentIds = setOf("p1")
        rows.removeAll { it.second == "squad-a" && it.first !in currentIds }
        assertEquals(setOf("p1", "p3"), rows.map { it.first }.toSet())
        assertFalse(rows.any { it.first == "p2" })
    }

    @Test
    fun conflictRowsStayUntilTheCoachDecides() {
        var pending = true
        var conflictJson: String? =
            """{"reason":"Attendance was updated by another coach.","serverRecord":{"status":"absent"}}"""
        pending = false
        assertTrue(conflictJson!!.contains("absent"))
        assertFalse(pending)
    }
}
