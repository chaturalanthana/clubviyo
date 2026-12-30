package com.clubviyo.player360.ui

import android.app.Application
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.clubviyo.player360.core.data.sync.SyncProblem
import com.clubviyo.player360.core.designsystem.theme.Player360Theme
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = Application::class)
class SyncProblemBannerTest {
    @get:Rule
    val compose = createComposeRule()

    private var problem by mutableStateOf(SyncProblem.FAILED)
    private var signInTaps = 0

    @Test
    fun saysWhatHappenedAndThatUnsentRecordingsAreKept() {
        show()
        shows("Sync failed. Unsent recordings are kept on this phone.")
        problem = SyncProblem.SERVER_ERROR
        shows("The club server keeps failing. The app will keep trying. Unsent recordings are kept on this phone.")
        compose.onNodeWithText("Sign in again").assertDoesNotExist()
    }

    @Test
    fun anExpiredSignInOffersToSignInAgain() {
        problem = SyncProblem.SIGN_IN_EXPIRED
        show()
        shows("Your sign-in has expired. Sign in again to sync. Unsent recordings are kept on this phone.")
        compose.onNodeWithText("Sign in again").performClick()
        assertEquals(1, signInTaps)
    }

    private fun show() = compose.setContent {
        Player360Theme { SyncProblemBanner(problem, onSignInAgain = { signInTaps += 1 }) }
    }

    private fun shows(text: String) {
        compose.onNodeWithText(text).assertIsDisplayed()
    }
}
