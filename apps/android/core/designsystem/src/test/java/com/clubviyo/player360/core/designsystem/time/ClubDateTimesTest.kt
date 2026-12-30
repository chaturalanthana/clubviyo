package com.clubviyo.player360.core.designsystem.time

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

class ClubDateTimesTest {
    @Test
    fun formatsUtcInstantInClubTimezone() {
        val formatted = ClubDateTimes.dateTime("2026-12-30T08:00:00.000Z", "Asia/Colombo")
        assertEquals("Wed 30 Dec 2026, 1:30 pm", formatted)
        assertFalse(formatted.contains("T08:00"))
    }

    @Test
    fun formatsDateOnlyValues() {
        assertEquals("Tue 1 Dec 2026", ClubDateTimes.date("2026-12-01", "Asia/Colombo"))
    }
}
