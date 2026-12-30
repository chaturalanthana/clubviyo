package com.clubviyo.player360.core.forms

object FormEngine {
    const val UPDATE_REQUIRED = "Update required"

    fun fieldType(raw: String?): FieldType = when (raw?.trim()?.lowercase()) {
        "number" -> FieldType.NUMBER
        "integer" -> FieldType.INTEGER
        "boolean" -> FieldType.BOOLEAN
        "text" -> FieldType.TEXT
        "option" -> FieldType.OPTION
        "rating" -> FieldType.RATING
        else -> FieldType.UNKNOWN
    }

    fun buildTemplate(
        templateId: String,
        templateVersionId: String,
        version: Int,
        name: String,
        kind: String,
        sportId: String?,
        refs: List<TemplateFieldRef>,
        parameters: List<ParameterSpec>,
        optionSets: List<OptionSetSpec>,
        units: List<UnitSpec>,
    ): FormTemplate {
        val parametersById = parameters.associateBy { it.id }
        val optionsBySet = optionSets.associateBy { it.id }
        val unitsById = units.associateBy { it.id }
        val fields = refs.sortedBy { it.sortOrder }.map { ref ->
            val parameter = parametersById[ref.parameterId]
            val versionId = ref.parameterVersionId.ifBlank { parameter?.versionId.orEmpty() }
            val rawType = parameter?.valueType.orEmpty()
            val type = if (parameter == null) FieldType.UNKNOWN else fieldType(rawType)
            FormField(
                parameterId = ref.parameterId,
                parameterVersionId = versionId,
                code = parameter?.code ?: ref.parameterId,
                name = parameter?.name ?: "Unknown field",
                rawValueType = rawType.ifBlank { "unknown" },
                type = type,
                required = ref.required,
                sortOrder = ref.sortOrder,
                minValue = parameter?.minValue,
                maxValue = parameter?.maxValue,
                unitSymbol = parameter?.unitId?.let { unitsById[it]?.symbol },
                options = parameter?.optionSetId?.let { optionsBySet[it]?.items }.orEmpty()
                    .sortedBy { it.sortOrder },
            )
        }
        return FormTemplate(
            templateId = templateId,
            templateVersionId = templateVersionId,
            version = version,
            name = name,
            kind = kind,
            sportId = sportId,
            fields = fields,
        )
    }

    fun validate(template: FormTemplate, values: Map<String, FormValue>): List<FieldIssue> {
        val issues = mutableListOf<FieldIssue>()
        template.fields.forEach { field ->
            val value = values[field.parameterId]
            if (field.type == FieldType.UNKNOWN) {
                issues += FieldIssue(field.parameterId, UPDATE_REQUIRED)
                return@forEach
            }
            if (value == null || value.isBlank()) {
                if (field.required) {
                    issues += FieldIssue(field.parameterId, "Required.")
                }
                return@forEach
            }
            issues += validateValue(field, value)
        }
        return issues
    }

    fun canSubmit(template: FormTemplate, values: Map<String, FormValue>): Boolean =
        validate(template, values).none { it.blocksSubmit }

    fun progress(template: FormTemplate, values: Map<String, FormValue>): Pair<Int, Int> {
        val filled = template.fields.count { field ->
            val value = values[field.parameterId]
            value != null && !value.isBlank() && validateValue(field, value).isEmpty() && field.type != FieldType.UNKNOWN
        }
        return filled to template.fields.size
    }

    private fun validateValue(field: FormField, value: FormValue): List<FieldIssue> {
        val issues = mutableListOf<FieldIssue>()
        when (field.type) {
            FieldType.NUMBER, FieldType.INTEGER -> {
                val number = value.numericValue
                if (number == null) {
                    issues += FieldIssue(field.parameterId, "Enter a number.")
                } else {
                    if (field.type == FieldType.INTEGER && number % 1.0 != 0.0) {
                        issues += FieldIssue(field.parameterId, "Enter a whole number.")
                    }
                    field.minValue?.let { min ->
                        if (number < min) issues += FieldIssue(field.parameterId, "Must be at least $min.")
                    }
                    field.maxValue?.let { max ->
                        if (number > max) issues += FieldIssue(field.parameterId, "Must be at most $max.")
                    }
                }
            }
            FieldType.BOOLEAN -> {
                if (value.booleanValue == null) {
                    issues += FieldIssue(field.parameterId, "Choose yes or no.")
                }
            }
            FieldType.TEXT -> {
                if (value.textValue.isNullOrBlank()) {
                    issues += FieldIssue(field.parameterId, "Enter text.")
                }
            }
            FieldType.OPTION, FieldType.RATING -> {
                val optionId = value.optionItemId
                if (optionId.isNullOrBlank() || field.options.none { it.id == optionId }) {
                    issues += FieldIssue(field.parameterId, "Choose one of the listed options.")
                }
            }
            FieldType.UNKNOWN -> issues += FieldIssue(field.parameterId, UPDATE_REQUIRED)
        }
        return issues
    }
}
