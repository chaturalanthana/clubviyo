package com.clubviyo.player360.assessment

import android.app.Application
import android.graphics.Bitmap
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import com.clubviyo.player360.core.data.api.PlayerSyncDto
import com.clubviyo.player360.core.data.api.SquadSummaryDto
import com.clubviyo.player360.core.data.feature.AssessmentDraft
import com.clubviyo.player360.core.data.feature.AssessmentDraftValue
import com.clubviyo.player360.core.designsystem.theme.Player360Theme
import com.clubviyo.player360.core.designsystem.time.ClubDateTimes
import com.clubviyo.player360.core.forms.FieldType
import com.clubviyo.player360.core.forms.FormField
import com.clubviyo.player360.core.forms.FormOption
import com.clubviyo.player360.core.forms.FormTemplate
import com.clubviyo.player360.core.forms.FormValue
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w411dp-h891dp", application = Application::class)
class AssessmentScreensTest {
    @get:Rule
    val compose = createComposeRule()

    private val zone = "Asia/Colombo"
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
    private val template = FormTemplate(
        templateId = "rapid",
        templateVersionId = "tv-1",
        version = 1,
        name = "Rapid assessment",
        kind = "assessment",
        sportId = "sport-rugby",
        fields = listOf(
            FormField("sprint", "pv-sprint", "sprint_10m", "10 m sprint", "number", FieldType.NUMBER, true, 0, 1.4, 3.0, "s"),
            FormField(
                "rating",
                "pv-rating",
                "coach_rating",
                "Coach rating",
                "rating",
                FieldType.RATING,
                true,
                1,
                options = listOf(FormOption("opt-5", "5", "5", 4)),
            ),
        ),
    )

    @Test
    fun playerFirstShowsProgressPendingAndClubTime() {
        val savedAt = "2026-12-30T08:00:00.000Z"
        compose.setContent {
            Player360Theme {
                AssessmentHomeScreen(
                    state = AssessmentHomeState(
                        loading = false,
                        squads = listOf(squad),
                        selectedSquadId = squad.id,
                        templates = listOf(template),
                        selectedTemplateId = template.templateId,
                        players = listOf(player),
                        drafts = mapOf(
                            player.id to AssessmentDraft(
                                squadId = squad.id,
                                playerId = player.id,
                                templateId = template.templateId,
                                templateVersionId = template.templateVersionId,
                                templateVersion = 1,
                                values = listOf(AssessmentDraftValue("sprint", "pv-sprint", numericValue = 1.8)),
                                updatedAt = savedAt,
                                pending = true,
                            ),
                        ),
                        pendingPlayerIds = setOf(player.id),
                        canCreate = true,
                        clubTimeZone = zone,
                    ),
                    onSquad = {},
                    onTemplate = {},
                    onMode = {},
                    onOpenPlayer = {},
                    onOpenParameter = { _, _ -> },
                )
            }
        }
        compose.onNodeWithTag("assessment-home").assertIsDisplayed()
        compose.onNodeWithText("1 of 2").assertIsDisplayed()
        compose.onNodeWithTag("pending-player-1").assertIsDisplayed()
        compose.onNodeWithText("Saved ${ClubDateTimes.dateTime(savedAt, zone)}").assertIsDisplayed()
        compose.onAllNodesWithText(savedAt).assertCountEquals(0)
        saveScreenshot("player-first")
    }

    @Test
    fun parameterFirstAndNumericPadSaveAndNext() {
        var mode = AssessmentMode.PARAMETER_FIRST
        var saved: FormValue? = null
        compose.setContent {
            var currentMode by remember { mutableStateOf(mode) }
            var capture by remember { mutableStateOf<CaptureState?>(null) }
            Player360Theme {
                if (capture == null) {
                    AssessmentHomeScreen(
                        state = AssessmentHomeState(
                            loading = false,
                            squads = listOf(squad),
                            selectedSquadId = squad.id,
                            templates = listOf(template),
                            selectedTemplateId = template.templateId,
                            mode = currentMode,
                            players = listOf(player),
                            canCreate = true,
                            clubTimeZone = zone,
                        ),
                        onSquad = {},
                        onTemplate = {},
                        onMode = { currentMode = it },
                        onOpenPlayer = {},
                        onOpenParameter = { parameterId, playerId ->
                            capture = CaptureState(
                                template = template,
                                player = player,
                                fieldIndex = template.fields.indexOfFirst { it.parameterId == parameterId },
                                values = emptyMap(),
                                canCreate = true,
                                clubTimeZone = zone,
                            )
                            assertEquals(player.id, playerId)
                        },
                    )
                } else {
                    val state = capture!!
                    AssessmentCaptureScreen(
                        state = state,
                        onValue = { value ->
                            saved = value
                            capture = state.copy(values = state.values + (value.parameterId to value))
                        },
                        onSaveNext = {},
                        onPrevious = {},
                        onSubmit = {},
                        onClose = { capture = null },
                    )
                }
            }
        }
        compose.onNodeWithTag("mode-parameter").performClick()
        compose.onNodeWithTag("parameter-list").assertIsDisplayed()
        saveScreenshot("parameter-first")
        compose.onNodeWithTag("open-parameter-sprint-player-1").performClick()
        compose.onNodeWithTag("numeric-pad").assertIsDisplayed()
        compose.onNodeWithTag("pad-1").performClick()
        compose.onNodeWithTag("pad-.").performClick()
        compose.onNodeWithTag("pad-8").performClick()
        compose.onNodeWithTag("save-next").assertIsDisplayed()
        assertEquals(1.8, saved?.numericValue)
        saveScreenshot("numeric-pad")
        assertFalse(saved?.textValue.isNullOrBlank())
    }

    private fun saveScreenshot(name: String) {
        val bitmap = compose.onRoot().captureToImage().asAndroidBitmap()
        val dirs = listOf(
            File("/cursor/stores/bc-603e4285-1357-483c-b2ba-f4dbd1b56cb5/media/rapid-assessment"),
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
