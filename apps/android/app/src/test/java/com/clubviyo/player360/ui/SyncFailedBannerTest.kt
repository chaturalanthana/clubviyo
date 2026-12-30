package com.clubviyo.player360.ui

import android.app.Application
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import com.clubviyo.player360.core.designsystem.theme.Player360Theme
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = Application::class)
class SyncFailedBannerTest {
    @get:Rule
    val compose = createComposeRule()

    @Test
    fun saysThatSyncFailedAndUnsentRecordingsAreKept() {
        compose.setContent { Player360Theme { SyncFailedBanner() } }
        compose.onNodeWithText("Sync failed. Unsent recordings are kept on this phone.").assertIsDisplayed()
    }
}
