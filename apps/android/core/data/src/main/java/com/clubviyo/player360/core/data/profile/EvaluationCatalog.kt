package com.clubviyo.player360.core.data.profile

import com.clubviyo.player360.core.data.api.SyncConfigResponse
import com.clubviyo.player360.core.forms.FormEngine
import com.clubviyo.player360.core.forms.FormOption
import com.clubviyo.player360.core.forms.FormTemplate
import com.clubviyo.player360.core.forms.OptionSetSpec
import com.clubviyo.player360.core.forms.ParameterSpec
import com.clubviyo.player360.core.forms.TemplateFieldRef
import com.clubviyo.player360.core.forms.UnitSpec

/**
 * Builds evaluation forms from the cached config pull. Each template keeps the
 * version id and parameter version ids captured with that template version.
 */
object EvaluationCatalog {
    fun evaluationTemplates(config: SyncConfigResponse?): List<FormTemplate> {
        if (config == null) return emptyList()
        val parameters = config.parameters.upserts.associateBy { it.id }
        val optionSets = config.optionSets.upserts.map { set ->
            OptionSetSpec(
                id = set.id,
                items = set.items
                    .filter { it.status == "active" }
                    .map { FormOption(it.id, it.code, it.label, it.sortOrder) },
            )
        }
        val units = config.measurementUnits.upserts.map { UnitSpec(it.id, it.symbol) }
        return config.templates.upserts
            .filter { it.kind == "evaluation" && it.status == "active" && it.versionId.isNotBlank() }
            .map { template ->
                val refs = template.definition.parameters.map { ref ->
                    TemplateFieldRef(
                        parameterId = ref.parameterId,
                        parameterVersionId = ref.parameterVersionId,
                        required = ref.required,
                        sortOrder = ref.sortOrder,
                    )
                }
                val specs = refs.mapNotNull { ref ->
                    val parameter = parameters[ref.parameterId] ?: return@mapNotNull null
                    ParameterSpec(
                        id = parameter.id,
                        code = parameter.code,
                        name = parameter.name,
                        versionId = ref.parameterVersionId.ifBlank { parameter.versionId },
                        valueType = parameter.valueType,
                        unitId = parameter.unitId,
                        optionSetId = parameter.optionSetId,
                        minValue = parameter.minValue,
                        maxValue = parameter.maxValue,
                    )
                }
                FormEngine.buildTemplate(
                    templateId = template.id,
                    templateVersionId = template.versionId,
                    version = template.version,
                    name = template.name,
                    kind = template.kind,
                    sportId = template.sportId,
                    refs = refs,
                    parameters = specs,
                    optionSets = optionSets,
                    units = units,
                )
            }
    }
}
