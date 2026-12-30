package com.clubviyo.player360.feature

import android.app.Application
import android.graphics.Bitmap
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import com.clubviyo.player360.core.data.api.CoachingDashboardResponse
import com.clubviyo.player360.core.data.api.OptionItemDto
import com.clubviyo.player360.core.data.api.PlayerSyncDto
import com.clubviyo.player360.core.data.api.SquadSummaryDto
import com.clubviyo.player360.core.data.api.TrainingSessionSyncDto
import com.clubviyo.player360.core.data.api.UpcomingFixtureDto
import com.clubviyo.player360.core.data.feature.AttendanceConflict
import com.clubviyo.player360.core.data.feature.AttendanceRow
import com.clubviyo.player360.core.data.feature.UnconfirmedCount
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
class FeatureScreensTest {
    @get:Rule
    val compose = createComposeRule()

    private val squad = SquadSummaryDto("squad-1", "SQD-0001", "Senior XV")
    private val player = PlayerSyncDto(
        id = "player-1",
        code = "PLY-0001",
        firstName = "Nimal",
        lastName = "Perera",
        squadId = "squad-1",
        jerseyNumber = "10",
        status = "active",
    )

    @Test
    fun dashboardShowsServerKpisAndUnconfirmedPendingMarks() {
        compose.setContent {
            Player360Theme {
                DashboardScreen(
                    state = DashboardUiState(
                        loading = false,
                        squads = listOf(squad),
                        selectedSquadId = squad.id,
                        dashboard = CoachingDashboardResponse(
                            squadId = squad.id,
                            squadName = squad.name,
                            playerCount = 22,
                            availableCount = 18,
                            unavailableCount = 4,
                            attendanceRate = 81,
                            averageAssessmentScore = 7.4,
                            assessmentCount = 12,
                            upcomingFixtures = listOf(UpcomingFixtureDto("fx-1", "2026-12-31T10:00:00.000Z")),
                        ),
                        pendingMarks = 2,
                    ),
                    onSelectSquad = {},
                    onRefresh = {},
                )
            }
        }
        compose.onNodeWithTag("dashboard-screen").assertIsDisplayed()
        compose.onNodeWithText("81%").assertIsDisplayed()
        compose.onNodeWithTag("dashboard-unconfirmed").assertIsDisplayed()
        saveScreenshot("dashboard")
    }

    @Test
    fun registrySearchFiltersCachedPlayers() {
        compose.setContent {
            var query by remember { mutableStateOf("") }
            val visible = listOf(player).filter {
                query.isBlank() || "${it.firstName} ${it.lastName}".contains(query, ignoreCase = true)
            }
            Player360Theme {
                RegistryScreen(
                    state = RegistryUiState(
                        loading = false,
                        query = query,
                        squads = listOf(squad),
                        players = visible,
                        photoUrl = { "" },
                    ),
                    onQuery = { query = it },
                    onSquad = {},
                    onStatus = {},
                    onPosition = {},
                )
            }
        }
        compose.onNodeWithTag("registry-search").performTextInput("Nimal")
        compose.onNodeWithText("Nimal Perera").assertIsDisplayed()
        saveScreenshot("registry")
    }

    @Test
    fun attendanceMarksOnePlayerAndShowsPendingCount() {
        var marked: String? = null
        compose.setContent {
            Player360Theme {
                AttendanceMarkScreen(
                    state = AttendanceUiState(
                        loading = false,
                        session = TrainingSessionSyncDto("session-1", squad.id, startsAt = "2026-12-30T08:00:00.000Z"),
                        rows = listOf(
                            AttendanceRow(player, status = "present", remarks = "On time", pending = true, conflictJson = null, recordedBy = null),
                        ),
                        statuses = listOf(
                            OptionItemDto("present", "present", "Present"),
                            OptionItemDto("absent", "absent", "Absent"),
                            OptionItemDto("excused", "excused", "Excused"),
                        ),
                        canEdit = true,
                        pendingCount = UnconfirmedCount(0, 1),
                    ),
                    sessionId = "session-1",
                    onToggle = {},
                    onMark = { _, status, _ -> marked = status },
                    onMarkSelected = { _, _ -> },
                )
            }
        }
        compose.onNodeWithText("Absent").performClick()
        compose.onNodeWithTag("attendance-count").assertIsDisplayed()
        compose.onNodeWithText("present · pending").assertIsDisplayed()
        assertEquals("absent", marked)
        saveScreenshot("attendance-mark")
    }

    @Test
    fun conflictScreenShowsLocalAndServerMarks() {
        compose.setContent {
            Player360Theme {
                AttendanceConflictScreen(
                    conflicts = listOf(
                        AttendanceConflict(
                            sessionId = "session-1",
                            playerId = "player-1",
                            playerName = "Nimal Perera",
                            localStatus = "present",
                            localRemarks = null,
                            serverStatus = "absent",
                            serverRemarks = null,
                            reason = "Attendance was updated by another coach.",
                            clientTransactionId = "tx-1",
                        ),
                    ),
                    onKeepServer = { _, _ -> },
                    onKeepLocal = {},
                )
            }
        }
        compose.onNodeWithTag("attendance-conflict-screen").assertIsDisplayed()
        compose.onNodeWithText("Keep server").assertIsDisplayed()
        compose.onNodeWithText("Keep mine").assertIsDisplayed()
        saveScreenshot("attendance-conflict")
    }

    @Test
    fun attendanceSessionListOpensASession() {
        var opened: String? = null
        compose.setContent {
            Player360Theme {
                AttendanceSessionListScreen(
                    state = AttendanceUiState(
                        loading = false,
                        squads = listOf(squad),
                        selectedSquadId = squad.id,
                        sessions = listOf(
                            TrainingSessionSyncDto("session-1", squad.id, startsAt = "2026-12-30T08:00:00.000Z", notes = "Skills"),
                        ),
                    ),
                    onSelectSquad = {},
                    onOpenSession = { opened = it },
                    onOpenConflicts = {},
                )
            }
        }
        compose.onNodeWithTag("session-session-1").performClick()
        assertEquals("session-1", opened)
        saveScreenshot("attendance-sessions")
    }

    private fun saveScreenshot(name: String) {
        val bitmap = compose.onRoot().captureToImage().asAndroidBitmap()
        val dirs = listOf(
            File("/cursor/stores/bc-603e4285-1357-483c-b2ba-f4dbd1b56cb5/media/attendance-dashboard-registry"),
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
