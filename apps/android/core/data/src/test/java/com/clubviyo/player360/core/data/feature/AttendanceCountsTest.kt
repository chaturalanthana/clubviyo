package com.clubviyo.player360.core.data.feature

import com.clubviyo.player360.core.data.api.IdListDelta
import com.clubviyo.player360.core.data.api.OptionItemDto
import com.clubviyo.player360.core.data.api.OptionSetDto
import com.clubviyo.player360.core.data.api.PlayerSyncDto
import com.clubviyo.player360.core.data.api.SyncConfigResponse
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AttendanceCountsTest {
    @Test
    fun lateCountsByDefaultAndCustomStatusesDoNot() {
        val rule = AttendanceStatusRule.from(null)
        assertEquals(
            listOf("present", "late"),
            listOf("present", "late", "absent", "excused", "partial").filter(rule::counts),
        )
        assertFalse(rule.counts(null))
    }

    @Test
    fun theClubSettingOverridesTheDefaultIncludingForInactiveStatuses() {
        val rule = rule(
            OptionItemDto("1", "present", "Present", countsTowardAttendance = true),
            OptionItemDto("2", "late", "Late", countsTowardAttendance = false),
            OptionItemDto("3", "partial", "Partial", status = "inactive", countsTowardAttendance = true),
        )
        assertEquals(listOf("present", "partial"), listOf("present", "late", "partial").filter(rule::counts))
    }

    @Test
    fun aSetCachedBeforeTheSettingExistedUsesTheDefaults() {
        val rule = rule(OptionItemDto("1", "late", "Late"), OptionItemDto("2", "absent", "Absent"))
        assertTrue(rule.counts("late"))
        assertFalse(rule.counts("absent"))
    }

    @Test
    fun pendingMarksAdjustTheCountAndStayVisibleAsUnconfirmed() {
        val rule = AttendanceStatusRule()
        val count = AttendanceCounts.attended(
            listOf(
                row("present", server = "present"),
                row("late", server = "late"),
                row("late", server = null, pending = true),
                row("present", server = "absent", pending = true),
                row("absent", server = "present", pending = true),
                row("excused", server = null, pending = true),
            ),
            rule,
        )
        assertEquals(3, count.serverValue)
        assertEquals(4, count.displayed)
        assertTrue(count.unconfirmed)
    }

    @Test
    fun changingPresentToLateDoesNotChangeTheCount() {
        val count = AttendanceCounts.attended(
            listOf(row("late", server = "present", pending = true)),
            AttendanceStatusRule(),
        )
        assertEquals(1, count.displayed)
        assertFalse(count.unconfirmed)
    }

    private fun rule(vararg items: OptionItemDto) = AttendanceStatusRule.from(
        SyncConfigResponse(
            serverTime = "2026-12-30T08:00:00.000Z",
            optionSets = IdListDelta(
                upserts = listOf(OptionSetDto("set", ATTENDANCE_STATUS_SET, "Attendance", items.toList())),
                ids = listOf("set"),
            ),
        ),
    )

    private fun row(status: String, server: String?, pending: Boolean = false) = AttendanceRow(
        player = PlayerSyncDto("p", "PLY-1", "Nimal", "Perera"),
        status = status,
        remarks = null,
        pending = pending,
        conflictJson = null,
        recordedBy = null,
        serverStatus = server,
    )
}
