package com.clubviyo.player360.core.data.offline

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class OfflineAccessPolicyTest {
    private val now = 1_700_000_000_000L

    @Test
    fun fullAccessInsideMedicalWindow() {
        val last = now - 2 * 3_600_000L
        val access = OfflineAccessPolicy.evaluate(last, now)
        assertEquals(OfflineAccess.FULL, access)
        assertTrue(OfflineAccessPolicy.canReadMedical(access))
        assertTrue(OfflineAccessPolicy.canReadNormalCache(access))
    }

    @Test
    fun medicalExpiresAfter24HoursWhileNormalRemains() {
        val last = now - 30 * 3_600_000L
        val access = OfflineAccessPolicy.evaluate(last, now)
        assertEquals(OfflineAccess.NORMAL_ONLY, access)
        assertFalse(OfflineAccessPolicy.canReadMedical(access))
        assertTrue(OfflineAccessPolicy.canReadNormalCache(access))
    }

    @Test
    fun normalCacheExpiresAfter72Hours() {
        val last = now - 80 * 3_600_000L
        val access = OfflineAccessPolicy.evaluate(last, now)
        assertEquals(OfflineAccess.RECORDINGS_ONLY, access)
        assertFalse(OfflineAccessPolicy.canReadNormalCache(access))
        assertTrue(OfflineAccessPolicy.keepUnsentRecordings())
    }

    @Test
    fun missingServerCheckKeepsOnlyRecordings() {
        val access = OfflineAccessPolicy.evaluate(null, now)
        assertEquals(OfflineAccess.RECORDINGS_ONLY, access)
        assertTrue(OfflineAccessPolicy.keepUnsentRecordings())
    }
}
