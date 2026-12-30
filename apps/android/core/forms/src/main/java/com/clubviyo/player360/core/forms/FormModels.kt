package com.clubviyo.player360.core.forms

/**
 * Value types the API currently defines. Anything else is [UNKNOWN] and must
 * stay visible as "Update required" rather than being dropped.
 */
enum class FieldType {
    NUMBER,
    INTEGER,
    BOOLEAN,
    TEXT,
    OPTION,
    RATING,
    UNKNOWN,
}

data class FormOption(
    val id: String,
    val code: String,
    val label: String,
    val sortOrder: Int = 0,
)

data class FormField(
    val parameterId: String,
    val parameterVersionId: String,
    val code: String,
    val name: String,
    val rawValueType: String,
    val type: FieldType,
    val required: Boolean,
    val sortOrder: Int,
    val minValue: Double? = null,
    val maxValue: Double? = null,
    val unitSymbol: String? = null,
    val options: List<FormOption> = emptyList(),
)

data class FormValue(
    val parameterId: String,
    val numericValue: Double? = null,
    val textValue: String? = null,
    val booleanValue: Boolean? = null,
    val optionItemId: String? = null,
) {
    fun isBlank(): Boolean =
        numericValue == null &&
            textValue.isNullOrBlank() &&
            booleanValue == null &&
            optionItemId.isNullOrBlank()
}

data class FormTemplate(
    val templateId: String,
    val templateVersionId: String,
    val version: Int,
    val name: String,
    val kind: String,
    val sportId: String? = null,
    val fields: List<FormField>,
) {
    val hasUnknownField: Boolean get() = fields.any { it.type == FieldType.UNKNOWN }
}

data class FieldIssue(
    val parameterId: String,
    val message: String,
    val blocksSubmit: Boolean = true,
)

data class ParameterSpec(
    val id: String,
    val code: String,
    val name: String,
    val versionId: String,
    val valueType: String,
    val unitId: String? = null,
    val optionSetId: String? = null,
    val minValue: Double? = null,
    val maxValue: Double? = null,
)

data class TemplateFieldRef(
    val parameterId: String,
    val parameterVersionId: String,
    val required: Boolean = false,
    val sortOrder: Int = 0,
)

data class OptionSetSpec(
    val id: String,
    val items: List<FormOption>,
)

data class UnitSpec(
    val id: String,
    val symbol: String?,
)
