package com.clubviyo.player360.assessment

import com.clubviyo.player360.core.data.api.AssessmentValuePayload
import com.clubviyo.player360.core.data.api.SyncConfigResponse
import com.clubviyo.player360.core.data.api.TemplateDto
import com.clubviyo.player360.core.data.feature.AssessmentCapturedField
import com.clubviyo.player360.core.data.feature.AssessmentCapturedOption
import com.clubviyo.player360.core.data.feature.AssessmentDraft
import com.clubviyo.player360.core.data.feature.AssessmentDraftValue
import com.clubviyo.player360.core.forms.FormEngine
import com.clubviyo.player360.core.forms.FormField
import com.clubviyo.player360.core.forms.FormOption
import com.clubviyo.player360.core.forms.FormTemplate
import com.clubviyo.player360.core.forms.FormValue
import com.clubviyo.player360.core.forms.OptionSetSpec
import com.clubviyo.player360.core.forms.ParameterSpec
import com.clubviyo.player360.core.forms.TemplateFieldRef
import com.clubviyo.player360.core.forms.UnitSpec

fun SyncConfigResponse.toFormTemplate(template: TemplateDto): FormTemplate {
    val parameters = parameters.upserts.map { row ->
        ParameterSpec(
            id = row.id,
            code = row.code,
            name = row.name,
            versionId = row.versionId,
            valueType = row.valueType,
            unitId = row.unitId,
            optionSetId = row.optionSetId,
            minValue = row.minValue,
            maxValue = row.maxValue,
        )
    }
    val optionSets = optionSets.upserts.map { set ->
        OptionSetSpec(
            id = set.id,
            items = set.items.filter { it.status == "active" }.map {
                FormOption(it.id, it.code, it.label, it.sortOrder)
            },
        )
    }
    val units = measurementUnits.upserts.map { UnitSpec(it.id, it.symbol) }
    val refs = template.definition.parameters.map { ref ->
        val pinned = ref.parameterVersionId.ifBlank {
            parameters.firstOrNull { it.id == ref.parameterId }?.versionId.orEmpty()
        }
        TemplateFieldRef(ref.parameterId, pinned, ref.required, ref.sortOrder)
    }
    return FormEngine.buildTemplate(
        templateId = template.id,
        templateVersionId = template.versionId,
        version = template.version,
        name = template.name,
        kind = template.kind,
        sportId = template.sportId,
        refs = refs,
        parameters = parameters,
        optionSets = optionSets,
        units = units,
    )
}

fun FormTemplate.capturedFields(): List<AssessmentCapturedField> =
    fields.map { field ->
        AssessmentCapturedField(
            parameterId = field.parameterId,
            parameterVersionId = field.parameterVersionId,
            code = field.code,
            name = field.name,
            rawValueType = field.rawValueType,
            required = field.required,
            sortOrder = field.sortOrder,
            minValue = field.minValue,
            maxValue = field.maxValue,
            unitSymbol = field.unitSymbol,
            options = field.options.map { AssessmentCapturedOption(it.id, it.code, it.label, it.sortOrder) },
        )
    }

fun AssessmentDraft.restoredTemplate(fallback: FormTemplate): FormTemplate {
    if (capturedFields.isEmpty()) return fallback.pinnedTo(this)
    return FormTemplate(
        templateId = templateId,
        templateVersionId = templateVersionId,
        version = templateVersion,
        name = templateName.ifBlank { fallback.name },
        kind = fallback.kind,
        sportId = fallback.sportId,
        fields = capturedFields.sortedBy { it.sortOrder }.map { field ->
            FormField(
                parameterId = field.parameterId,
                parameterVersionId = field.parameterVersionId,
                code = field.code,
                name = field.name,
                rawValueType = field.rawValueType,
                type = FormEngine.fieldType(field.rawValueType),
                required = field.required,
                sortOrder = field.sortOrder,
                minValue = field.minValue,
                maxValue = field.maxValue,
                unitSymbol = field.unitSymbol,
                options = field.options.map { FormOption(it.id, it.code, it.label, it.sortOrder) },
            )
        },
    )
}

fun FormTemplate.pinnedTo(draft: AssessmentDraft): FormTemplate {
    if (draft.templateVersionId == templateVersionId && draft.values.all { value ->
            fields.firstOrNull { it.parameterId == value.parameterId }?.parameterVersionId == value.parameterVersionId
        }
    ) {
        return this
    }
    return copy(
        templateVersionId = draft.templateVersionId,
        version = draft.templateVersion,
        fields = fields.map { field ->
            val pinned = draft.values.firstOrNull { it.parameterId == field.parameterId }?.parameterVersionId
                ?: draft.capturedFields.firstOrNull { it.parameterId == field.parameterId }?.parameterVersionId
            if (pinned.isNullOrBlank()) field else field.copy(parameterVersionId = pinned)
        },
    )
}

fun AssessmentDraft.toValues(): Map<String, FormValue> =
    values.associate { row ->
        row.parameterId to FormValue(
            parameterId = row.parameterId,
            numericValue = row.numericValue,
            textValue = row.textValue,
            booleanValue = row.booleanValue,
            optionItemId = row.optionItemId,
        )
    }

fun Map<String, FormValue>.toDraftValues(template: FormTemplate): List<AssessmentDraftValue> =
    template.fields.mapNotNull { field ->
        val value = this[field.parameterId] ?: return@mapNotNull null
        if (value.isBlank()) return@mapNotNull null
        AssessmentDraftValue(
            parameterId = field.parameterId,
            parameterVersionId = field.parameterVersionId,
            numericValue = value.numericValue,
            textValue = value.textValue,
            booleanValue = value.booleanValue,
            optionItemId = value.optionItemId,
        )
    }

fun Map<String, FormValue>.toSubmitValues(template: FormTemplate): List<AssessmentValuePayload> =
    template.fields.mapNotNull { field ->
        val value = this[field.parameterId] ?: return@mapNotNull null
        if (value.isBlank() && !field.required) return@mapNotNull null
        AssessmentValuePayload(
            parameterId = field.parameterId,
            parameterVersionId = field.parameterVersionId,
            numericValue = value.numericValue,
            textValue = value.textValue,
            booleanValue = value.booleanValue,
            optionItemId = value.optionItemId,
        )
    }
