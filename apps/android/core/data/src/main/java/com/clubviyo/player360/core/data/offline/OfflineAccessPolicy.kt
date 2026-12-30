package com.clubviyo.player360.core.data.offline

data class OfflinePolicy(
    val normalAccessHours: Int = 72,
    val medicalAccessHours: Int = 24,
)

enum class OfflineAccess {
    FULL,
    NORMAL_ONLY,
    RECORDINGS_ONLY,
}

object OfflineAccessPolicy {
    fun evaluate(
        lastServerCheckEpochMs: Long?,
        nowEpochMs: Long,
        policy: OfflinePolicy = OfflinePolicy(),
    ): OfflineAccess {
        if (lastServerCheckEpochMs == null) return OfflineAccess.RECORDINGS_ONLY
        if (nowEpochMs < lastServerCheckEpochMs) return OfflineAccess.RECORDINGS_ONLY
        val elapsedHours = (nowEpochMs - lastServerCheckEpochMs) / 3_600_000.0
        return when {
            elapsedHours <= policy.medicalAccessHours -> OfflineAccess.FULL
            elapsedHours <= policy.normalAccessHours -> OfflineAccess.NORMAL_ONLY
            else -> OfflineAccess.RECORDINGS_ONLY
        }
    }

    fun canReadNormalCache(access: OfflineAccess): Boolean =
        access == OfflineAccess.FULL || access == OfflineAccess.NORMAL_ONLY

    fun canReadMedical(access: OfflineAccess): Boolean = access == OfflineAccess.FULL

    /** Unsent recordings are never discarded when a window expires. */
    fun keepUnsentRecordings(): Boolean = true
}
