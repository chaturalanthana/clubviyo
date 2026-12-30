package com.clubviyo.player360.core.data.offline

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class OfflineWindowHardeningTest {
    private val now = 1_700_000_000_000L

    @Test
    fun clubConfiguredHoursReplaceTheDefaults() {
        val policy = OfflinePolicy(normalAccessHours = 10, medicalAccessHours = 2)
        assertEquals(OfflineAccess.FULL, OfflineAccessPolicy.evaluate(now - 1 * 3_600_000L, now, policy))
        assertEquals(OfflineAccess.NORMAL_ONLY, OfflineAccessPolicy.evaluate(now - 3 * 3_600_000L, now, policy))
        assertEquals(OfflineAccess.RECORDINGS_ONLY, OfflineAccessPolicy.evaluate(now - 11 * 3_600_000L, now, policy))
    }

    @Test
    fun clockMovedBackwardsKeepsOnlyRecordings() {
        val access = OfflineAccessPolicy.evaluate(now + 3_600_000L, now)
        assertEquals(OfflineAccess.RECORDINGS_ONLY, access)
        assertFalse(OfflineAccessPolicy.canReadNormalCache(access))
        assertTrue(OfflineAccessPolicy.keepUnsentRecordings())
    }

    @Test
    fun expiredWindowStillKeepsUnsentRecordings() {
        val access = OfflineAccessPolicy.evaluate(now - 80 * 3_600_000L, now)
        assertEquals(OfflineAccess.RECORDINGS_ONLY, access)
        assertTrue(OfflineAccessPolicy.keepUnsentRecordings())
    }
}
