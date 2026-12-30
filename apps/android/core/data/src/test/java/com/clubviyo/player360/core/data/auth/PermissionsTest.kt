package com.clubviyo.player360.core.data.auth

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PermissionsTest {
    @Test
    fun exactAndWildcardGrants() {
        assertTrue(Permissions.has(listOf("players.view"), "players.view"))
        assertTrue(Permissions.has(listOf("players.*"), "players.edit"))
        assertTrue(Permissions.has(listOf("*.view"), "training.view"))
        assertFalse(Permissions.has(listOf("players.view"), "training.view"))
    }
}
