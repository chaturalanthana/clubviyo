package com.clubviyo.player360.core.data.feature

import com.clubviyo.player360.core.data.api.SyncConfigResponse

const val ATTENDANCE_STATUS_SET = "attendance_status"

data class UnconfirmedCount(
    val serverValue: Int,
    val pendingDelta: Int,
) {
    val displayed: Int get() = serverValue + pendingDelta
    val unconfirmed: Boolean get() = pendingDelta != 0
}

/**
 * Which attendance statuses count as attended, from the club's option set. Deactivated statuses are
 * included so past marks keep their meaning. A code without a synced setting uses the same default
 * as the server.
 */
data class AttendanceStatusRule(private val countsByCode: Map<String, Boolean> = emptyMap()) {
    fun counts(status: String?): Boolean =
        status != null && (countsByCode[status] ?: (status.lowercase() in COUNTED_BY_DEFAULT))

    companion object {
        private val COUNTED_BY_DEFAULT = setOf("present", "late")

        fun from(config: SyncConfigResponse?): AttendanceStatusRule {
            val items = config?.optionSets?.upserts?.firstOrNull { it.code == ATTENDANCE_STATUS_SET }?.items.orEmpty()
            return AttendanceStatusRule(
                items.mapNotNull { item -> item.countsTowardAttendance?.let { item.code to it } }.toMap(),
            )
        }
    }
}

object AttendanceCounts {
    fun attended(rows: List<AttendanceRow>, rule: AttendanceStatusRule): UnconfirmedCount {
        val pending = rows.filter { it.pending }
        return UnconfirmedCount(
            serverValue = rows.count { rule.counts(it.serverStatus) },
            pendingDelta = pending.count { rule.counts(it.status) } - pending.count { rule.counts(it.serverStatus) },
        )
    }
}
