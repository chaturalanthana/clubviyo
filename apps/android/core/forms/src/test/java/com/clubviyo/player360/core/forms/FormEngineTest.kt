package com.clubviyo.player360.core.forms

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class FormEngineTest {
    private val ratingOptions = OptionSetSpec(
        id = "rating-set",
        items = listOf(
            FormOption("opt-1", "1", "1", 0),
            FormOption("opt-5", "5", "5", 4),
        ),
    )

    @Test
    fun rugbyAndCricketTemplatesShareTheSameEngine() {
        val rugby = sampleTemplate(
            sportId = "sport-rugby",
            fields = listOf(
                field("sprint", "number", min = 1.4, max = 3.0, unit = "s"),
                field("rating", "rating", optionSetId = "rating-set"),
            ),
        )
        val cricket = sampleTemplate(
            sportId = "sport-cricket",
            fields = listOf(
                field("runs", "integer", min = 0.0, max = 50.0),
                field("strike", "boolean"),
                field("notes", "text", required = false),
                field("shot", "option", optionSetId = "rating-set"),
            ),
        )
        assertTrue(FormEngine.canSubmit(rugby, rugbyValues()))
        assertTrue(
            FormEngine.canSubmit(
                cricket,
                mapOf(
                    "runs" to FormValue("runs", numericValue = 12.0),
                    "strike" to FormValue("strike", booleanValue = true),
                    "shot" to FormValue("shot", optionItemId = "opt-5"),
                ),
            ),
        )
        assertEquals(2, rugby.fields.size)
        assertEquals(4, cricket.fields.size)
    }

    @Test
    fun requiredMinMaxAndOptionRulesAreEnforced() {
        val template = sampleTemplate(
            sportId = "sport-rugby",
            fields = listOf(
                field("sprint", "number", min = 1.4, max = 3.0),
                field("rating", "rating", optionSetId = "rating-set"),
            ),
        )
        val missing = FormEngine.validate(template, emptyMap())
        assertTrue(missing.any { it.message == "Required." })
        val tooFast = FormEngine.validate(
            template,
            mapOf(
                "sprint" to FormValue("sprint", numericValue = 1.1),
                "rating" to FormValue("rating", optionItemId = "opt-5"),
            ),
        )
        assertTrue(tooFast.any { it.message.contains("at least") })
        val badOption = FormEngine.validate(
            template,
            mapOf(
                "sprint" to FormValue("sprint", numericValue = 1.8),
                "rating" to FormValue("rating", optionItemId = "missing"),
            ),
        )
        assertTrue(badOption.any { it.message.contains("options") })
        assertTrue(FormEngine.canSubmit(template, rugbyValues()))
    }

    @Test
    fun unknownFieldTypeShowsUpdateRequiredAndBlocksSubmit() {
        val template = sampleTemplate(
            sportId = "sport-cricket",
            fields = listOf(
                field("runs", "integer"),
                field("mystery", "heatmap"),
            ),
        )
        assertEquals(FieldType.UNKNOWN, template.fields[1].type)
        assertEquals(2, template.fields.size)
        val issues = FormEngine.validate(
            template,
            mapOf("runs" to FormValue("runs", numericValue = 4.0)),
        )
        assertTrue(issues.any { it.parameterId == "mystery" && it.message == FormEngine.UPDATE_REQUIRED })
        assertFalse(FormEngine.canSubmit(template, mapOf("runs" to FormValue("runs", numericValue = 4.0))))
    }

    @Test
    fun integerRejectsFractionalValues() {
        val template = sampleTemplate(
            sportId = "sport-cricket",
            fields = listOf(field("runs", "integer", min = 0.0, max = 20.0)),
        )
        val issues = FormEngine.validate(template, mapOf("runs" to FormValue("runs", numericValue = 4.5)))
        assertTrue(issues.any { it.message.contains("whole") })
    }

    private fun rugbyValues() = mapOf(
        "sprint" to FormValue("sprint", numericValue = 1.8),
        "rating" to FormValue("rating", optionItemId = "opt-5"),
    )

    private fun field(
        id: String,
        type: String,
        min: Double? = null,
        max: Double? = null,
        unit: String? = null,
        optionSetId: String? = null,
        required: Boolean = true,
    ) = FieldFixture(id, type, min, max, unit, optionSetId, required)

    private fun sampleTemplate(sportId: String, fields: List<FieldFixture>): FormTemplate {
        val parameters = fields.map { fixture ->
            ParameterSpec(
                id = fixture.id,
                code = fixture.id,
                name = fixture.id,
                versionId = "${fixture.id}-v1",
                valueType = fixture.type,
                unitId = fixture.unit?.let { "unit-$it" },
                optionSetId = fixture.optionSetId,
                minValue = fixture.min,
                maxValue = fixture.max,
            )
        }
        val units = fields.mapNotNull { it.unit }.distinct().map { UnitSpec("unit-$it", it) }
        return FormEngine.buildTemplate(
            templateId = "tpl-$sportId",
            templateVersionId = "tpl-$sportId-v1",
            version = 1,
            name = "Rapid",
            kind = "assessment",
            sportId = sportId,
            refs = fields.mapIndexed { index, fixture ->
                TemplateFieldRef(fixture.id, "${fixture.id}-v1", fixture.required, index)
            },
            parameters = parameters,
            optionSets = listOf(ratingOptions),
            units = units,
        )
    }

    private data class FieldFixture(
        val id: String,
        val type: String,
        val min: Double?,
        val max: Double?,
        val unit: String?,
        val optionSetId: String?,
        val required: Boolean,
    )
}
