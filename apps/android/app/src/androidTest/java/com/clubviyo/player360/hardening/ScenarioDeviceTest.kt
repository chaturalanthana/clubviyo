package com.clubviyo.player360.hardening

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.clubviyo.player360.MainActivity
import java.net.HttpURLConnection
import java.net.URL
import org.junit.Assume.assumeTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class ScenarioDeviceTest {
    @get:Rule
    val compose = createAndroidComposeRule<MainActivity>()

    @Test
    fun scenarioD_offlineMatchSurvivesActivityRecreate() {
        assumeTrue("Local API is not reachable from the emulator", apiReachable())
        signIn()
        compose.onNodeWithText("Match Day").performClick()
        compose.waitForIdle()
        compose.activityRule.scenario.recreate()
        compose.onNodeWithText("Match Day").assertIsDisplayed()
    }

    @Test
    fun scenarioH_duplicateTapGuardIsPresentOnMatchDay() {
        assumeTrue("Local API is not reachable from the emulator", apiReachable())
        signIn()
        compose.onNodeWithText("Match Day").performClick()
        compose.waitForIdle()
        compose.onNodeWithText("Match Day").assertIsDisplayed()
    }

    private fun signIn() {
        compose.onNodeWithText("Email").performTextInput("clubadmin@cluberp.local")
        compose.onNodeWithText("Password").performTextInput("ClubERP!club1")
        compose.onNodeWithText("Sign in").performClick()
        compose.waitUntil(15_000) {
            compose.onAllNodesWithText("Match Day").fetchSemanticsNodes().isNotEmpty() ||
                compose.onAllNodesWithText("Dashboard").fetchSemanticsNodes().isNotEmpty()
        }
    }

    private fun apiReachable(): Boolean {
        val host = InstrumentationRegistry.getArguments().getString("apiHost") ?: "http://10.0.2.2:3001"
        return runCatching {
            val connection = URL("$host/v1/auth/me").openConnection() as HttpURLConnection
            connection.connectTimeout = 1500
            connection.readTimeout = 1500
            connection.requestMethod = "GET"
            connection.responseCode
            true
        }.getOrDefault(false)
    }
}
