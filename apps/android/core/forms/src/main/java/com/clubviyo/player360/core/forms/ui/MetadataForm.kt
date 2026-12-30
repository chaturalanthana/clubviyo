package com.clubviyo.player360.core.forms.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.clubviyo.player360.core.forms.FieldIssue
import com.clubviyo.player360.core.forms.FieldType
import com.clubviyo.player360.core.forms.FormEngine
import com.clubviyo.player360.core.forms.FormField
import com.clubviyo.player360.core.forms.FormTemplate
import com.clubviyo.player360.core.forms.FormValue

@Composable
fun MetadataForm(
    template: FormTemplate,
    values: Map<String, FormValue>,
    issues: List<FieldIssue>,
    onValueChange: (FormValue) -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        template.fields.forEach { field ->
            MetadataField(
                field = field,
                value = values[field.parameterId],
                issue = issues.firstOrNull { it.parameterId == field.parameterId }?.message,
                enabled = enabled,
                onValueChange = onValueChange,
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun MetadataField(
    field: FormField,
    value: FormValue?,
    issue: String?,
    onValueChange: (FormValue) -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    Column(modifier.fillMaxWidth().testTag("field-${field.parameterId}"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        val unit = field.unitSymbol?.let { " ($it)" }.orEmpty()
        Text("${field.name}$unit", style = MaterialTheme.typography.titleMedium)
        when (field.type) {
            FieldType.NUMBER, FieldType.INTEGER -> {
                val text = value?.textValue ?: value?.numericValue?.let { number ->
                    if (field.type == FieldType.INTEGER) number.toInt().toString() else number.toString()
                }.orEmpty()
                OutlinedTextField(
                    value = text,
                    onValueChange = { raw ->
                        val parsed = raw.toDoubleOrNull()
                        onValueChange(FormValue(field.parameterId, numericValue = parsed, textValue = raw.ifBlank { null }))
                    },
                    enabled = enabled,
                    keyboardOptions = KeyboardOptions(
                        keyboardType = if (field.type == FieldType.INTEGER) KeyboardType.Number else KeyboardType.Decimal,
                    ),
                    modifier = Modifier.fillMaxWidth().testTag("input-${field.parameterId}"),
                )
                NumericPad(
                    value = text,
                    allowDecimal = field.type == FieldType.NUMBER,
                    enabled = enabled,
                    onValueChange = { raw ->
                        onValueChange(
                            FormValue(
                                parameterId = field.parameterId,
                                numericValue = raw.toDoubleOrNull(),
                                textValue = raw.ifBlank { null },
                            ),
                        )
                    },
                )
            }
            FieldType.BOOLEAN -> {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(
                        selected = value?.booleanValue == true,
                        onClick = { onValueChange(FormValue(field.parameterId, booleanValue = true)) },
                        enabled = enabled,
                        label = { Text("Yes") },
                        modifier = Modifier.testTag("input-${field.parameterId}"),
                    )
                    FilterChip(
                        selected = value?.booleanValue == false,
                        onClick = { onValueChange(FormValue(field.parameterId, booleanValue = false)) },
                        enabled = enabled,
                        label = { Text("No") },
                        modifier = Modifier.testTag("boolean-no-${field.parameterId}"),
                    )
                }
            }
            FieldType.TEXT -> {
                OutlinedTextField(
                    value = value?.textValue.orEmpty(),
                    onValueChange = { onValueChange(FormValue(field.parameterId, textValue = it)) },
                    enabled = enabled,
                    modifier = Modifier.fillMaxWidth().testTag("input-${field.parameterId}"),
                )
            }
            FieldType.OPTION, FieldType.RATING -> {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    field.options.forEach { option ->
                        FilterChip(
                            selected = value?.optionItemId == option.id,
                            onClick = { onValueChange(FormValue(field.parameterId, optionItemId = option.id)) },
                            enabled = enabled,
                            label = { Text(option.label) },
                            modifier = Modifier.testTag("option-${option.id}"),
                        )
                    }
                }
            }
            FieldType.UNKNOWN -> {
                Text(
                    FormEngine.UPDATE_REQUIRED,
                    color = MaterialTheme.colorScheme.error,
                    modifier = Modifier.testTag("update-required-${field.parameterId}"),
                )
                Text(
                    "This field type (${field.rawValueType}) is not supported in this app version.",
                    style = MaterialTheme.typography.bodyMedium,
                )
            }
        }
        if (!issue.isNullOrBlank()) {
            Text(issue, color = MaterialTheme.colorScheme.error)
        }
    }
}

@Composable
fun NumericPad(
    value: String,
    allowDecimal: Boolean,
    onValueChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    val keys = listOf(
        listOf("1", "2", "3"),
        listOf("4", "5", "6"),
        listOf("7", "8", "9"),
        listOf(if (allowDecimal) "." else "", "0", "⌫"),
    )
    Column(modifier.fillMaxWidth().testTag("numeric-pad"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        keys.forEach { row ->
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                row.forEach { key ->
                    TextButton(
                        onClick = {
                            if (!enabled || key.isEmpty()) return@TextButton
                            val next = when (key) {
                                "⌫" -> value.dropLast(1)
                                "." -> if (value.contains('.')) value else if (value.isEmpty()) "0." else "$value."
                                else -> value + key
                            }
                            onValueChange(next)
                        },
                        enabled = enabled && key.isNotEmpty(),
                        modifier = Modifier.weight(1f).height(56.dp).testTag("pad-$key"),
                    ) {
                        Text(key.ifBlank { " " }, style = MaterialTheme.typography.headlineSmall)
                    }
                }
            }
        }
    }
}
