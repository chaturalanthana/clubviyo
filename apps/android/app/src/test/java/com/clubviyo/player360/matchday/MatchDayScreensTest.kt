package com.clubviyo.player360.matchday

import android.app.Application
import android.graphics.Bitmap
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import com.clubviyo.player360.core.data.api.MatchEventDto
import com.clubviyo.player360.core.data.api.PlayerSyncDto
import com.clubviyo.player360.core.data.db.LocalMatchEventEntity
import com.clubviyo.player360.core.data.feature.MatchDayBoard
import com.clubviyo.player360.core.data.feature.MatchDayCounts
import com.clubviyo.player360.core.data.feature.MatchDayFixture
import com.clubviyo.player360.core.data.feature.MatchDayPlayer
import com.clubviyo.player360.core.data.feature.MatchDayTile
import com.clubviyo.player360.core.designsystem.theme.Player360Theme
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w411dp-h891dp", application = Application::class)
class MatchDayScreensTest {
    @get:Rule
    val compose = createComposeRule()

    private val fixture = MatchDayFixture(
        id = "fx-1",
        squadId = "squad-1",
        squadName = "Senior XV",
        homeAway = "home",
        kickoffAt = "2026-12-31T10:00:00.000Z",
        status = "scheduled",
    )
    private val player = PlayerSyncDto("player-1", "PLY-0001", "Nimal", "Perera", squadId = "squad-1", jerseyNumber = "10")
    private val tiles = listOf(
        MatchDayTile("p-try", "pv-try", "try", "Try", 1),
        MatchDayTile("p-runs", "pv-runs", "runs", "Runs", 1),
        MatchDayTile("p-wicket", "pv-wicket", "wicket", "Wicket", 2),
    )

    @Test
    fun fixtureListShowsClubTimezoneInsteadOfRawIso() {
        compose.setContent {
            Player360Theme {
                MatchDayListScreen(
                    state = MatchDayListUiState(
                        loading = false,
                        fixtures = listOf(fixture),
                        timezone = "Asia/Colombo",
                    ),
                    onOpenFixture = {},
                    onRefresh = {},
                )
            }
        }
        compose.onNodeWithText("2026-12-31T10:00:00.000Z").assertDoesNotExist()
        compose.onNodeWithText("Thu 31 Dec 2026, 3:30 pm").assertIsDisplayed()
        saveScreenshot("match-day-fixtures")
    }

    @Test
    fun jerseyGridAndTemplateTilesRecordWithUnconfirmedCountAndUndo() {
        var recorded: String? = null
        var undone = false
        val local = LocalMatchEventEntity(
            clientTransactionId = "tx-1",
            fixtureId = "fx-1",
            squadId = "squad-1",
            playerId = player.id,
            parameterVersionId = "pv-try",
            eventCode = "try",
            eventKind = "event",
            reversesClientTransactionId = null,
            reversesServerId = null,
            serverId = null,
            pending = true,
            recordedBy = "user-1",
            occurredAt = "2026-12-30T08:00:00.000Z",
            createdAtEpochMs = 1,
        )
        val board = MatchDayBoard(
            fixture = fixture,
            players = listOf(MatchDayPlayer(player, "10")),
            tiles = tiles.take(1),
            templateName = "Match events",
            serverEvents = listOf(
                MatchEventDto("srv-1", "fx-1", player.id, eventCode = "try", eventKind = "event"),
            ),
            localEvents = listOf(local),
            recorderIds = emptyList(),
            canRecord = true,
            blockedReason = null,
            timezone = "Asia/Colombo",
            lastUndo = local,
        )
        val counts = mapOf(
            "${player.id}:try" to MatchDayCounts.count(board.serverEvents, board.localEvents, player.id, "try"),
        )
        compose.setContent {
            Player360Theme {
                MatchDayRecordScreen(
                    state = MatchDayRecordUiState(
                        loading = false,
                        board = board,
                        selectedPlayerId = player.id,
                        counts = counts,
                    ),
                    onSelectPlayer = {},
                    onRecord = { recorded = it.code },
                    onUndo = { undone = true },
                    onRefresh = {},
                )
            }
        }
        compose.onNodeWithTag("jersey-10").assertIsDisplayed()
        compose.onNodeWithTag("count-try", useUnmergedTree = true).assertIsDisplayed()
        compose.onNodeWithText("2").assertIsDisplayed()
        compose.onNodeWithTag("unconfirmed-try", useUnmergedTree = true).assertIsDisplayed()
        compose.onNodeWithTag("tile-try").performClick()
        compose.onNodeWithTag("match-day-undo").performClick()
        compose.onNodeWithText("Reset demo").assertDoesNotExist()
        assertEquals("try", recorded)
        assertEquals(true, undone)
        saveScreenshot("match-day-record")
    }

    @Test
    fun cricketTilesRenderFromTheMatchTemplate() {
        val board = MatchDayBoard(
            fixture = fixture,
            players = listOf(MatchDayPlayer(player, "10")),
            tiles = tiles.drop(1),
            templateName = "Cricket match",
            serverEvents = emptyList(),
            localEvents = emptyList(),
            recorderIds = emptyList(),
            canRecord = true,
            blockedReason = null,
            timezone = "Pacific/Auckland",
            lastUndo = null,
        )
        compose.setContent {
            Player360Theme {
                MatchDayRecordScreen(
                    state = MatchDayRecordUiState(loading = false, board = board, selectedPlayerId = player.id),
                    onSelectPlayer = {},
                    onRecord = {},
                    onUndo = {},
                    onRefresh = {},
                )
            }
        }
        compose.onNodeWithText("Runs").assertIsDisplayed()
        compose.onNodeWithText("Wicket").assertIsDisplayed()
        compose.onNodeWithText("Try").assertDoesNotExist()
        compose.onNodeWithText("Thu 31 Dec 2026, 11:00 pm").assertIsDisplayed()
        saveScreenshot("match-day-cricket")
    }

    @Test
    fun missingSportTemplateShowsTheReasonAndNoTiles() {
        val reason = "No active match template for Cricket. Ask a club admin to add one, then refresh."
        val board = MatchDayBoard(
            fixture = fixture,
            players = listOf(MatchDayPlayer(player, "10")),
            tiles = emptyList(),
            templateName = null,
            serverEvents = emptyList(),
            localEvents = emptyList(),
            recorderIds = emptyList(),
            canRecord = false,
            blockedReason = reason,
            timezone = "Asia/Colombo",
            lastUndo = null,
        )
        compose.setContent {
            Player360Theme {
                MatchDayRecordScreen(
                    state = MatchDayRecordUiState(loading = false, board = board, selectedPlayerId = player.id),
                    onSelectPlayer = {},
                    onRecord = {},
                    onUndo = {},
                    onRefresh = {},
                )
            }
        }
        compose.onNodeWithText(reason).assertIsDisplayed()
        compose.onNodeWithTag("tile-try").assertDoesNotExist()
    }

    private fun saveScreenshot(name: String) {
        val bitmap = compose.onRoot().captureToImage().asAndroidBitmap()
        val dirs = listOf(
            File("/cursor/stores/bc-603e4285-1357-483c-b2ba-f4dbd1b56cb5/media/match-day"),
            File("build/screenshots"),
        )
        dirs.forEach { dir ->
            dir.mkdirs()
            File(dir, "$name.png").outputStream().use { out ->
                bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)
            }
        }
    }
}
