package com.clubviyo.player360.core.data.feature

data class UnconfirmedCount(
    val serverValue: Int,
    val pendingDelta: Int,
) {
    val displayed: Int get() = serverValue + pendingDelta
    val unconfirmed: Boolean get() = pendingDelta != 0
}

object AttendanceCounts {
    fun presentCount(
        serverPresent: Int,
        pendingPresentNotOnServer: Int,
        pendingChangedAwayFromPresent: Int,
    ): UnconfirmedCount = UnconfirmedCount(
        serverValue = serverPresent,
        pendingDelta = pendingPresentNotOnServer - pendingChangedAwayFromPresent,
    )
}
