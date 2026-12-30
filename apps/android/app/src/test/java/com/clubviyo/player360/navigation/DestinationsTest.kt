package com.clubviyo.player360.navigation

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class DestinationsTest {
    @Test
    fun hidesDestinationsWithoutPermission() {
        val visible = Destinations.visibleFeatures(listOf("players.view"))
        assertEquals(listOf("registry", "assessments", "profile"), visible.map { it.route })
    }

    @Test
    fun adminSeesEveryPlaceholder() {
        val visible = Destinations.visibleFeatures(
            listOf("dashboard.view", "performance.view", "training.view", "players.view", "fixtures.view"),
        )
        assertEquals(6, visible.size)
        assertTrue(visible.any { it.route == Destinations.MATCH_DAY })
    }
}
