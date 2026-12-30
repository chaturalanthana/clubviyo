package com.clubviyo.player360.core.data.feature

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class AttendanceCountsTest {
    @Test
    fun pendingMarksStayVisibleAsUnconfirmed() {
        val count = AttendanceCounts.presentCount(
            serverPresent = 8,
            pendingPresentNotOnServer = 2,
            pendingChangedAwayFromPresent = 1,
        )
        assertEquals(9, count.displayed)
        assertTrue(count.unconfirmed)
    }
}
