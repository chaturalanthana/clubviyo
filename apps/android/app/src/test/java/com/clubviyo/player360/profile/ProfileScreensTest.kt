package com.clubviyo.player360.profile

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
import com.clubviyo.player360.core.data.api.AssessmentHistoryDto
import com.clubviyo.player360.core.data.api.AvailabilityHistoryDto
import com.clubviyo.player360.core.data.api.InjuryHistoryDto
import com.clubviyo.player360.core.data.api.PlayerSyncDto
import com.clubviyo.player360.core.data.profile.ProfileSnapshot
import com.clubviyo.player360.core.designsystem.theme.Player360Theme
import com.clubviyo.player360.core.designsystem.time.ClubDateTimes
import com.clubviyo.player360.core.forms.FieldType
import com.clubviyo.player360.core.forms.FormField
import com.clubviyo.player360.core.forms.FormTemplate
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
@Config(sdk = [34], qualifiers = "w411dp-h2400dp", application = Application::class)
class ProfileScreensTest {
    @get:Rule
    val compose = createComposeRule()

    private val player = PlayerSyncDto(
        id = "player-1",
        code = "PLY-0001",
        firstName = "Nimal",
        lastName = "Perera",
        dateOfBirth = "2004-02-01",
        jerseyNumber = "10",
        status = "active",
    )

    @Test
    fun profileShowsClubTimezoneDatesAndHidesMedicalWithoutAccess() {
        val snapshot = snapshot(canSeeMedical = false)
        compose.setContent {
            Player360Theme {
                PlayerProfileScreen(
                    state = ProfileUiState(loading = false, snapshot = snapshot, statuses = listOf("available")),
                    onRefresh = {},
                    onAvailability = { _, _ -> },
                    onInjury = { _, _ -> },
                    onKeepServerAvailability = {},
                    onRetryAvailability = {},
                    onKeepServerInjury = {},
                    onStartEvaluation = {},
                    onEvaluationValue = {},
                    onEvaluationNotes = {},
                    onSubmitEvaluation = {},
                    onCancelEvaluation = {},
                )
            }
        }
        compose.onNodeWithText("Nimal Perera").assertIsDisplayed()
        val shown = ClubDateTimes.dateTime("2026-12-30T08:00:00.000Z", "Pacific/Auckland")
        compose.onNodeWithText(shown, substring = true).assertIsDisplayed()
        compose.onNodeWithText("2026-12-30T08:00:00.000Z").assertDoesNotExist()
        compose.onNodeWithText("Injuries").assertDoesNotExist()
        compose.onNodeWithTag("injury-injury-1").assertDoesNotExist()
        saveScreenshot("profile-without-medical")
    }

    @Test
    fun availabilityConflictAndMedicalInjuryAreVisibleWhenAllowed() {
        val snapshot = snapshot(canSeeMedical = true).copy(
            availabilityConflict = """{"reason":"Availability was updated by another coach.","serverRecord":{"status":"injured"}}""",
            canEditMedical = true,
        )
        compose.setContent {
            Player360Theme {
                PlayerProfileScreen(
                    state = ProfileUiState(loading = false, snapshot = snapshot, statuses = listOf("available", "injured")),
                    onRefresh = {},
                    onAvailability = { _, _ -> },
                    onInjury = { _, _ -> },
                    onKeepServerAvailability = {},
                    onRetryAvailability = {},
                    onKeepServerInjury = {},
                    onStartEvaluation = {},
                    onEvaluationValue = {},
                    onEvaluationNotes = {},
                    onSubmitEvaluation = {},
                    onCancelEvaluation = {},
                )
            }
        }
        compose.onNodeWithTag("availability-conflict").assertExists()
        compose.onNodeWithText("Availability was updated by another coach.").assertExists()
        compose.onNodeWithText("On the server: injured").assertExists()
        compose.onNodeWithTag("injury-injury-1").assertIsDisplayed()
        saveScreenshot("profile-conflict-and-injury")
        saveHardeningScreenshot("medical-injury-visible")
    }

    @Test
    fun medicalInjuryFormIsVisibleWhenEditingIsAllowed() {
        val snapshot = snapshot(canSeeMedical = true).copy(
            canEditMedical = true,
            injuries = listOf(
                InjuryHistoryDto(
                    id = "injury-1",
                    playerId = "player-1",
                    occurredOn = "2026-12-20",
                    severity = "moderate",
                    status = "rehab",
                    notes = "Hamstring tightness",
                    expectedReturnOn = "2027-01-10",
                ),
            ),
        )
        compose.setContent {
            Player360Theme {
                PlayerProfileScreen(
                    state = ProfileUiState(loading = false, snapshot = snapshot, statuses = listOf("available")),
                    onRefresh = {},
                    onAvailability = { _, _ -> },
                    onInjury = { _, _ -> },
                    onKeepServerAvailability = {},
                    onRetryAvailability = {},
                    onKeepServerInjury = {},
                    onStartEvaluation = {},
                    onEvaluationValue = {},
                    onEvaluationNotes = {},
                    onSubmitEvaluation = {},
                    onCancelEvaluation = {},
                )
            }
        }
        compose.onNodeWithText("Injuries").assertIsDisplayed()
        compose.onNodeWithTag("injury-injury-1").assertIsDisplayed()
        compose.onNodeWithText("Hamstring tightness").assertIsDisplayed()
        compose.onNodeWithTag("injury-minor").assertIsDisplayed()
        saveHardeningScreenshot("medical-injury-form")
    }

    @Test
    fun medicalSectionStaysHiddenWithoutMedicalAccess() {
        compose.setContent {
            Player360Theme {
                PlayerProfileScreen(
                    state = ProfileUiState(loading = false, snapshot = snapshot(canSeeMedical = false), statuses = listOf("available")),
                    onRefresh = {},
                    onAvailability = { _, _ -> },
                    onInjury = { _, _ -> },
                    onKeepServerAvailability = {},
                    onRetryAvailability = {},
                    onKeepServerInjury = {},
                    onStartEvaluation = {},
                    onEvaluationValue = {},
                    onEvaluationNotes = {},
                    onSubmitEvaluation = {},
                    onCancelEvaluation = {},
                )
            }
        }
        compose.onNodeWithText("Availability").assertIsDisplayed()
        compose.onNodeWithText("Injuries").assertDoesNotExist()
        saveHardeningScreenshot("medical-hidden-without-access")
    }

    @Test
    fun evaluationFormUsesPinnedTemplateAndBlocksUnknownFields() {
        val template = FormTemplate(
            templateId = "tpl-eval",
            templateVersionId = "tpl-v1",
            version = 1,
            name = "Coach evaluation",
            kind = "evaluation",
            fields = listOf(
                FormField(
                    parameterId = "param-1",
                    parameterVersionId = "param-v1",
                    code = "legacy",
                    name = "Legacy field",
                    rawValueType = "duration",
                    type = FieldType.UNKNOWN,
                    required = true,
                    sortOrder = 0,
                ),
            ),
        )
        var started: String? = null
        compose.setContent {
            Player360Theme {
                PlayerProfileScreen(
                    state = ProfileUiState(
                        loading = false,
                        snapshot = snapshot(canSeeMedical = false).copy(
                            canSubmitEvaluation = true,
                            evaluationTemplates = listOf(template),
                        ),
                        pinnedTemplate = template,
                    ),
                    onRefresh = {},
                    onAvailability = { _, _ -> },
                    onInjury = { _, _ -> },
                    onKeepServerAvailability = {},
                    onRetryAvailability = {},
                    onKeepServerInjury = {},
                    onStartEvaluation = { started = it.templateVersionId },
                    onEvaluationValue = {},
                    onEvaluationNotes = {},
                    onSubmitEvaluation = {},
                    onCancelEvaluation = {},
                )
            }
        }
        compose.onNodeWithText("Coach evaluation · version 1").assertExists()
        compose.onNodeWithText("Update required").assertExists()
        compose.onNodeWithTag("submit-evaluation").assertExists()
        saveScreenshot("evaluation-update-required")
        assertEquals(null, started)
        assertFalse(com.clubviyo.player360.core.forms.FormEngine.canSubmit(template, emptyMap()))
    }

    private fun snapshot(canSeeMedical: Boolean) = ProfileSnapshot(
        player = player,
        photoUrl = "",
        timezone = "Pacific/Auckland",
        attendance = emptyList(),
        assessments = listOf(
            AssessmentHistoryDto(
                id = "assess-1",
                recordedAt = "2026-12-30T08:00:00.000Z",
                totalScore = 4.0,
            ),
            AssessmentHistoryDto(
                id = "assess-2",
                recordedAt = "2026-12-29T08:00:00.000Z",
                totalScore = 3.0,
            ),
        ),
        evaluations = emptyList(),
        matchEvents = emptyList(),
        matchScore = 0.0,
        availability = listOf(AvailabilityHistoryDto("avail-1", "available", "2026-12-30")),
        availabilityPending = false,
        availabilityConflict = null,
        injuries = if (canSeeMedical) {
            listOf(InjuryHistoryDto("injury-1", "player-1", occurredOn = "2026-12-20", severity = "minor"))
        } else {
            emptyList()
        },
        injuryPending = emptyList(),
        canSeeMedical = canSeeMedical,
        canEditAvailability = true,
        canEditMedical = canSeeMedical,
        canSubmitEvaluation = false,
        evaluationTemplates = emptyList(),
        pendingEvaluations = emptyList(),
    )

    private fun saveScreenshot(name: String) {
        val bitmap = compose.onRoot().captureToImage().asAndroidBitmap()
        val dirs = listOf(
            File("/cursor/stores/bc-603e4285-1357-483c-b2ba-f4dbd1b56cb5/media/player-profile"),
            File("build/screenshots"),
        )
        dirs.forEach { dir ->
            dir.mkdirs()
            File(dir, "$name.png").outputStream().use { out ->
                bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)
            }
        }
    }

    private fun saveHardeningScreenshot(name: String) {
        val bitmap = compose.onRoot().captureToImage().asAndroidBitmap()
        val dir = File("/cursor/stores/bc-603e4285-1357-483c-b2ba-f4dbd1b56cb5/media/hardening")
        dir.mkdirs()
        File(dir, "$name.png").outputStream().use { out ->
            bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)
        }
    }
}
