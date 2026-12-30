package com.clubviyo.player360.assessment

import com.clubviyo.player360.core.data.api.IdListDelta
import com.clubviyo.player360.core.data.api.OptionItemDto
import com.clubviyo.player360.core.data.api.OptionSetDto
import com.clubviyo.player360.core.data.api.ParameterDto
import com.clubviyo.player360.core.data.api.SyncConfigResponse
import com.clubviyo.player360.core.data.api.TemplateDefinitionDto
import com.clubviyo.player360.core.data.api.TemplateDto
import com.clubviyo.player360.core.data.api.TemplateParameterRefDto
import com.clubviyo.player360.core.data.feature.AssessmentDraft
import com.clubviyo.player360.core.data.feature.AssessmentDraftValue
import com.clubviyo.player360.core.forms.FormEngine
import com.clubviyo.player360.core.forms.FormValue
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class AssessmentCatalogTest {
    @Test
    fun rugbyAndCricketTemplatesBuildFromTheSameConfigShape() {
        val rugby = config(
            sportId = "sport-rugby",
            parameters = listOf(
                parameter("sprint", "sprint_10m", "number", "pv-sprint", min = 1.4, max = 3.0),
                parameter("rating", "coach_rating", "rating", "pv-rating", optionSetId = "rating-set"),
            ),
            template = template("rapid", "tv-rugby", "sport-rugby", listOf("sprint", "rating")),
        )
        val cricket = config(
            sportId = "sport-cricket",
            parameters = listOf(
                parameter("runs", "runs", "integer", "pv-runs", min = 0.0, max = 50.0),
                parameter("strike", "on_strike", "boolean", "pv-strike"),
            ),
            template = template("nets", "tv-cricket", "sport-cricket", listOf("runs", "strike")),
        )
        val rugbyForm = rugby.toFormTemplate(rugby.templates.upserts.first())
        val cricketForm = cricket.toFormTemplate(cricket.templates.upserts.first())
        assertEquals("tv-rugby", rugbyForm.templateVersionId)
        assertEquals(listOf("pv-sprint", "pv-rating"), rugbyForm.fields.map { it.parameterVersionId })
        assertTrue(
            FormEngine.canSubmit(
                rugbyForm,
                mapOf(
                    "sprint" to FormValue("sprint", numericValue = 1.8),
                    "rating" to FormValue("rating", optionItemId = "opt-5"),
                ),
            ),
        )
        assertTrue(
            FormEngine.canSubmit(
                cricketForm,
                mapOf(
                    "runs" to FormValue("runs", numericValue = 12.0),
                    "strike" to FormValue("strike", booleanValue = false),
                ),
            ),
        )
    }

    @Test
    fun restoredDraftKeepsTheCapturedTemplateVersion() {
        val current = config(
            sportId = "sport-rugby",
            parameters = listOf(parameter("sprint", "sprint_10m", "number", "pv-new", min = 1.4, max = 3.0)),
            template = template("rapid", "tv-new", "sport-rugby", listOf("sprint"), parameterVersionId = "pv-new"),
        ).let { it.toFormTemplate(it.templates.upserts.first()) }
        val draft = AssessmentDraft(
            squadId = "squad-1",
            playerId = "player-1",
            templateId = "rapid",
            templateVersionId = "tv-old",
            templateVersion = 1,
            templateName = "Rapid assessment",
            values = listOf(AssessmentDraftValue("sprint", "pv-old", numericValue = 1.8)),
            capturedFields = current.copy(
                templateVersionId = "tv-old",
                version = 1,
                fields = current.fields.map { it.copy(parameterVersionId = "pv-old") },
            ).capturedFields(),
            updatedAt = "2026-12-30T08:00:00.000Z",
        )
        val restored = draft.restoredTemplate(current)
        assertEquals("tv-old", restored.templateVersionId)
        assertEquals("pv-old", restored.fields.single().parameterVersionId)
        assertEquals("tv-new", current.templateVersionId)
        val payload = draft.toValues().toSubmitValues(restored)
        assertEquals("pv-old", payload.single().parameterVersionId)
    }

    private fun parameter(
        id: String,
        code: String,
        valueType: String,
        versionId: String,
        min: Double? = null,
        max: Double? = null,
        optionSetId: String? = null,
    ) = ParameterDto(
        id = id,
        code = code,
        name = code,
        versionId = versionId,
        version = 1,
        valueType = valueType,
        optionSetId = optionSetId,
        minValue = min,
        maxValue = max,
    )

    private fun template(
        id: String,
        versionId: String,
        sportId: String,
        parameterIds: List<String>,
        parameterVersionId: String = "",
    ) = TemplateDto(
        id = id,
        code = id,
        name = id,
        kind = "assessment",
        versionId = versionId,
        version = 1,
        sportId = sportId,
        definition = TemplateDefinitionDto(
            parameters = parameterIds.mapIndexed { index, parameterId ->
                TemplateParameterRefDto(parameterId, parameterVersionId, required = true, sortOrder = index)
            },
        ),
    )

    private fun config(
        sportId: String,
        parameters: List<ParameterDto>,
        template: TemplateDto,
    ) = SyncConfigResponse(
        serverTime = "2026-12-30T08:00:00.000Z",
        optionSets = IdListDelta(
            upserts = listOf(
                OptionSetDto(
                    id = "rating-set",
                    code = "rating_5",
                    name = "Rating",
                    items = listOf(OptionItemDto("opt-5", "5", "5", 4)),
                ),
            ),
        ),
        parameters = IdListDelta(upserts = parameters, ids = parameters.map { it.id }),
        templates = IdListDelta(upserts = listOf(template.copy(sportId = sportId)), ids = listOf(template.id)),
    )
}
