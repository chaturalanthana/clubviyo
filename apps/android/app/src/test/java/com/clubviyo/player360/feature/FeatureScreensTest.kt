package com.clubviyo.player360.feature

import android.app.Application
import android.graphics.Bitmap
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertTextEquals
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
    private val squadPlayers = listOf(
        "Nimal" to "Perera",
        "Kasun" to "Silva",
        "Dinesh" to "Fernando",
        "Tharindu" to "Jayasuriya",
        "Sahan" to "Wijesinghe",
        "Lahiru" to "Bandara",
        "Isuru" to "Gunasekara",
        "Chamara" to "Rathnayake",
        "Nuwan" to "Kulasekara",
        "Mahela" to "Jayawardene",
        "Kumar" to "Sangakkara",
        "Angelo" to "Mathews",
        "Thisara" to "Perera",
        "Lasith" to "Malinga",
        "Rangana" to "Herath",
        "Suranga" to "Lakmal",
        "Dhananjaya" to "de Silva",
        "Kusal" to "Mendis",
        "Pathum" to "Nissanka",
        "Charith" to "Asalanka",
    ).mapIndexed { index, (first, last) ->
        PlayerSyncDto(
            id = "player-${index + 1}",
            code = "PLY-%04d".format(index + 1),
            firstName = first,
            lastName = last,
            squadId = squad.id,
            jerseyNumber = (index + 1).toString(),
            status = "active",
        )
    }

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
                            upcomingFixtures = listOf(
                                UpcomingFixtureDto(
                                    id = "fx-1",
                                    kickoffAt = "2026-12-31T10:00:00.000Z",
                                    homeAway = "home",
                                    opponentName = "Kandy SC",
                                ),
                            ),
                        ),
                        pendingMarks = 2,
                        timeZone = "Asia/Colombo",
                    ),
                    onSelectSquad = {},
                    onRefresh = {},
                )
            }
        }
        compose.onNodeWithTag("dashboard-screen").assertIsDisplayed()
        compose.onNodeWithText("81%").assertIsDisplayed()
        compose.onNodeWithText("Home vs Kandy SC").assertIsDisplayed()
        compose.onNodeWithText("Thu 31 Dec 2026, 3:30 pm").assertIsDisplayed()
        compose.onNodeWithTag("dashboard-unconfirmed").assertIsDisplayed()
        saveScreenshot("dashboard")
    }

    @Test
    fun dashboardUsesNavySurfacesInDarkTheme() {
        compose.setContent {
            Player360Theme(darkTheme = true) {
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
                            upcomingFixtures = listOf(
                                UpcomingFixtureDto(
                                    id = "fx-1",
                                    kickoffAt = "2026-12-31T10:00:00.000Z",
                                    homeAway = "home",
                                    opponentName = "Kandy SC",
                                ),
                            ),
                        ),
                        pendingMarks = 2,
                        timeZone = "Asia/Colombo",
                    ),
                    onSelectSquad = {},
                    onRefresh = {},
                )
            }
        }
        compose.onNodeWithText("Home vs Kandy SC").assertIsDisplayed()
        saveScreenshot("dashboard-dark")
    }

    @Test
    fun registrySearchFiltersCachedPlayers() {
        var openedPlayer: String? = null
        compose.setContent {
            var query by remember { mutableStateOf("") }
            val visible = squadPlayers.filter {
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
                    onOpenPlayer = { openedPlayer = it },
                )
            }
        }
        compose.onNodeWithText("Nimal Perera").assertIsDisplayed()
        compose.onNodeWithText("Kasun Silva").assertIsDisplayed()
        saveScreenshot("registry")
        compose.onNodeWithTag("registry-player-player-1").performClick()
        assertEquals("player-1", openedPlayer)
        compose.onNodeWithTag("registry-search").performTextInput("Nimal")
        compose.onNodeWithText("Nimal Perera").assertIsDisplayed()
    }

    @Test
    fun attendanceMarksOnePlayerAndShowsPendingCount() {
        var marked: String? = null
        compose.setContent {
            Player360Theme {
                AttendanceMarkScreen(
                    state = AttendanceUiState(
                        loading = false,
                        session = TrainingSessionSyncDto(
                            "session-1",
                            squad.id,
                            startsAt = "2026-12-30T08:00:00.000Z",
                            notes = "Skills",
                        ),
                        rows = squadPlayers.mapIndexed { index, item ->
                            val status = when (index % 5) {
                                0 -> "present"
                                1 -> "absent"
                                2 -> "excused"
                                3 -> "late"
                                else -> null
                            }
                            AttendanceRow(
                                player = item,
                                status = status,
                                remarks = if (index == 0) "On time" else null,
                                pending = index == 0,
                                conflictJson = null,
                                recordedBy = null,
                            )
                        },
                        statuses = listOf(
                            OptionItemDto("present", "present", "Present"),
                            OptionItemDto("absent", "absent", "Absent"),
                            OptionItemDto("excused", "excused", "Excused"),
                            OptionItemDto("late", "late", "Late"),
                        ),
                        canEdit = true,
                        pendingCount = UnconfirmedCount(0, 1),
                        timeZone = "Asia/Colombo",
                        focusedPlayerId = player.id,
                    ),
                    sessionId = "session-1",
                    onToggle = {},
                    onFocus = {},
                    onMark = { _, status, _ -> marked = status },
                    onMarkSelected = { _, _ -> },
                    onOpenConflicts = {},
                )
            }
        }
        compose.onNodeWithText("Skills").assertIsDisplayed()
        compose.onNodeWithTag("attendance-bulk").assertIsDisplayed()
        compose.onNodeWithText("Kasun Silva").assertIsDisplayed()
        compose.onNodeWithTag("status-player-4", useUnmergedTree = true).assertTextEquals("Late")
        compose.onNodeWithTag("mark-player-1-late").performClick()
        compose.onNodeWithTag("attendance-count").assertTextEquals("Attended 1 · unconfirmed")
        compose.onNodeWithText("Present · pending · On time").assertIsDisplayed()
        compose.onNodeWithText("Remarks for Nimal Perera").assertIsDisplayed()
        compose.onNodeWithText("Wed 30 Dec 2026, 1:30 pm").assertIsDisplayed()
        assertEquals("late", marked)
        saveScreenshot("attendance-mark")
    }

    @Test
    fun sessionScreenShowsAMarkThatWasNotSavedBecauseOfAConflict() {
        var opened = false
        compose.setContent {
            Player360Theme {
                AttendanceMarkScreen(
                    state = AttendanceUiState(
                        loading = false,
                        rows = listOf(
                            AttendanceRow(
                                player = player,
                                status = "absent",
                                remarks = null,
                                pending = false,
                                conflictJson = """{"reason":"Attendance was updated by another coach.","serverRecord":{}}""",
                                recordedBy = null,
                                serverStatus = "late",
                            ),
                        ),
                        statuses = listOf(OptionItemDto("absent", "absent", "Absent"), OptionItemDto("late", "late", "Late")),
                        pendingCount = UnconfirmedCount(1, 0),
                    ),
                    sessionId = "session-1",
                    onToggle = {},
                    onFocus = {},
                    onMark = { _, _, _ -> },
                    onMarkSelected = { _, _ -> },
                    onOpenConflicts = { opened = true },
                )
            }
        }
        compose.onNodeWithTag("status-player-1", useUnmergedTree = true).assertTextEquals("Absent")
        compose.onNodeWithTag("conflict-player-1", useUnmergedTree = true)
            .assertTextEquals("Not saved. Another coach's mark is on the server: Late.")
        compose.onNodeWithText("1 conflict(s) need a decision").performClick()
        assertEquals(true, opened)
        saveScreenshot("attendance-session-conflict")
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
                    statuses = listOf(
                        OptionItemDto("present", "present", "Present"),
                        OptionItemDto("absent", "absent", "Absent"),
                    ),
                    onKeepServer = { _, _ -> },
                    onKeepLocal = {},
                )
            }
        }
        compose.onNodeWithTag("attendance-conflict-screen").assertIsDisplayed()
        compose.onNodeWithText("Your mark: Present").assertIsDisplayed()
        compose.onNodeWithText("Server mark: Absent").assertIsDisplayed()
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
                        timeZone = "Asia/Colombo",
                    ),
                    onSelectSquad = {},
                    onOpenSession = { opened = it },
                    onOpenConflicts = {},
                )
            }
        }
        compose.onNodeWithTag("session-session-1").performClick()
        assertEquals("session-1", opened)
        compose.onNodeWithText("Skills").assertIsDisplayed()
        compose.onNodeWithText("Wed 30 Dec 2026, 1:30 pm").assertIsDisplayed()
        saveScreenshot("attendance-sessions")
    }

    private fun saveScreenshot(name: String) {
        val bitmap = compose.onRoot().captureToImage().asAndroidBitmap()
        val dirs = listOf(
            File("/cursor/stores/bc-603e4285-1357-483c-b2ba-f4dbd1b56cb5/media/player360-polish"),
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
