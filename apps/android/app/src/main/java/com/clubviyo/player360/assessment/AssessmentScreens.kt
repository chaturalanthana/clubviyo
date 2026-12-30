package com.clubviyo.player360.assessment

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.FilterChip
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.clubviyo.player360.core.data.api.PlayerSyncDto
import com.clubviyo.player360.core.designsystem.component.Player360Card
import com.clubviyo.player360.core.designsystem.component.Player360PrimaryButton
import com.clubviyo.player360.core.designsystem.theme.Warning
import com.clubviyo.player360.core.designsystem.time.ClubDateTimes
import com.clubviyo.player360.core.forms.FormEngine
import com.clubviyo.player360.core.forms.FormField
import com.clubviyo.player360.core.forms.FormTemplate
import com.clubviyo.player360.core.forms.FormValue
import com.clubviyo.player360.core.forms.ui.MetadataField

@Composable
fun RapidAssessmentRoute(viewModel: RapidAssessmentViewModel = hiltViewModel()) {
    val home by viewModel.home.collectAsStateWithLifecycle()
    val capture by viewModel.capture.collectAsStateWithLifecycle()
    val open = capture
    if (open != null) {
        AssessmentCaptureScreen(
            state = open,
            onValue = viewModel::changeValue,
            onSaveNext = viewModel::saveAndNext,
            onPrevious = viewModel::previous,
            onSubmit = viewModel::submit,
            onClose = viewModel::closeCapture,
        )
    } else {
        AssessmentHomeScreen(
            state = home,
            onSquad = viewModel::selectSquad,
            onTemplate = viewModel::selectTemplate,
            onMode = viewModel::selectMode,
            onOpenPlayer = viewModel::openPlayer,
            onOpenParameter = viewModel::openParameter,
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun AssessmentHomeScreen(
    state: AssessmentHomeState,
    onSquad: (String) -> Unit,
    onTemplate: (String) -> Unit,
    onMode: (AssessmentMode) -> Unit,
    onOpenPlayer: (String) -> Unit,
    onOpenParameter: (String, String) -> Unit,
) {
    val template = state.templates.firstOrNull { it.templateId == state.selectedTemplateId }
    Column(Modifier.fillMaxSize().padding(16.dp).testTag("assessment-home"), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("Rapid assessment", style = MaterialTheme.typography.headlineMedium)
        if (state.blockedReason != null && state.templates.isEmpty()) {
            Text(state.blockedReason, modifier = Modifier.testTag("assessment-blocked"))
        } else {
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            state.squads.forEach { squad ->
                FilterChip(
                    selected = squad.id == state.selectedSquadId,
                    onClick = { onSquad(squad.id) },
                    label = { Text(squad.name) },
                )
            }
        }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            state.templates.forEach { item ->
                FilterChip(
                    selected = item.templateId == state.selectedTemplateId,
                    onClick = { onTemplate(item.templateId) },
                    label = { Text(item.name) },
                )
            }
        }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilterChip(
                selected = state.mode == AssessmentMode.PLAYER_FIRST,
                onClick = { onMode(AssessmentMode.PLAYER_FIRST) },
                label = { Text("Player first") },
                modifier = Modifier.testTag("mode-player"),
            )
            FilterChip(
                selected = state.mode == AssessmentMode.PARAMETER_FIRST,
                onClick = { onMode(AssessmentMode.PARAMETER_FIRST) },
                label = { Text("Parameter first") },
                modifier = Modifier.testTag("mode-parameter"),
            )
        }
        if (template != null && state.mode == AssessmentMode.PLAYER_FIRST) {
            LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.testTag("player-list")) {
                items(state.players, key = { it.id }) { player ->
                    PlayerProgressCard(
                        player = player,
                        template = template,
                        draft = state.drafts[player.id],
                        pending = player.id in state.pendingPlayerIds,
                        zone = state.clubTimeZone,
                        onClick = { onOpenPlayer(player.id) },
                    )
                }
            }
        }
        if (template != null && state.mode == AssessmentMode.PARAMETER_FIRST) {
            LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.testTag("parameter-list")) {
                items(template.fields, key = { it.parameterId }) { field ->
                    ParameterProgressCard(
                        field = field,
                        players = state.players,
                        drafts = state.drafts,
                        pending = state.pendingPlayerIds,
                        zone = state.clubTimeZone,
                        onOpen = { playerId -> onOpenParameter(field.parameterId, playerId) },
                    )
                }
            }
        }
        }
    }
}

@Composable
private fun PlayerProgressCard(
    player: PlayerSyncDto,
    template: FormTemplate,
    draft: com.clubviyo.player360.core.data.feature.AssessmentDraft?,
    pending: Boolean,
    zone: String?,
    onClick: () -> Unit,
) {
    val values = draft?.toValues().orEmpty()
    val progressTemplate = draft?.restoredTemplate(template) ?: template
    val (done, total) = FormEngine.progress(progressTemplate, values)
    Player360Card(Modifier.fillMaxWidth().testTag("player-${player.id}")) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("${player.firstName} ${player.lastName}", style = MaterialTheme.typography.titleMedium)
            Text("${player.code}${player.jerseyNumber?.let { " · #$it" }.orEmpty()}")
            LinearProgressIndicator(progress = { if (total == 0) 0f else done.toFloat() / total }, modifier = Modifier.fillMaxWidth())
            Text("$done of $total")
            if (pending) Text("Pending", color = Warning, modifier = Modifier.testTag("pending-${player.id}"))
            if (draft?.updatedAt != null && !zone.isNullOrBlank()) {
                Text("Saved ${ClubDateTimes.dateTime(draft.updatedAt, zone)}")
            }
            TextButton(onClick = onClick, modifier = Modifier.testTag("open-${player.id}")) { Text("Open") }
        }
    }
}

@Composable
private fun ParameterProgressCard(
    field: FormField,
    players: List<PlayerSyncDto>,
    drafts: Map<String, com.clubviyo.player360.core.data.feature.AssessmentDraft>,
    pending: Set<String>,
    zone: String?,
    onOpen: (String) -> Unit,
) {
    val filled = players.count { player ->
        drafts[player.id]?.toValues()?.get(field.parameterId)?.isBlank() == false
    }
    Player360Card(Modifier.fillMaxWidth().testTag("parameter-${field.parameterId}")) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(field.name, style = MaterialTheme.typography.titleMedium)
            Text("$filled of ${players.size} players")
            players.forEach { player ->
                val draft = drafts[player.id]
                val value = draft?.toValues()?.get(field.parameterId)
                val label = when {
                    player.id in pending -> "Pending"
                    value == null || value.isBlank() -> "Not started"
                    zone.isNullOrBlank() -> "Saved"
                    else -> "Saved ${ClubDateTimes.time(draft.updatedAt, zone)}"
                }
                TextButton(
                    onClick = { onOpen(player.id) },
                    modifier = Modifier.testTag("open-parameter-${field.parameterId}-${player.id}"),
                ) {
                    Text("${player.firstName} ${player.lastName} · $label")
                }
            }
        }
    }
}

@Composable
fun AssessmentCaptureScreen(
    state: CaptureState,
    onValue: (FormValue) -> Unit,
    onSaveNext: () -> Unit,
    onPrevious: () -> Unit,
    onSubmit: () -> Unit,
    onClose: () -> Unit,
) {
    val field = state.template.fields.getOrNull(state.fieldIndex)
    val (done, total) = FormEngine.progress(state.template, state.values)
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp).testTag("assessment-capture"),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(state.template.name, style = MaterialTheme.typography.headlineMedium)
        Text("${state.player.firstName} ${state.player.lastName}")
        Text("Progress $done of $total", modifier = Modifier.testTag("assessment-progress"))
        if (state.pending) Text("Pending", color = Warning, modifier = Modifier.testTag("capture-pending"))
        if (state.savedAt != null && !state.clubTimeZone.isNullOrBlank()) {
            Text("Saved ${ClubDateTimes.dateTime(state.savedAt, state.clubTimeZone)}")
        }
        LinearProgressIndicator(progress = { if (total == 0) 0f else done.toFloat() / total }, modifier = Modifier.fillMaxWidth())
        if (field != null) {
            MetadataField(
                field = field,
                value = state.values[field.parameterId],
                issue = state.issue,
                onValueChange = onValue,
            )
        }
        if (state.message != null) Text(state.message)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            TextButton(onClick = onPrevious, modifier = Modifier.weight(1f)) { Text("Back") }
            TextButton(onClick = onSaveNext, modifier = Modifier.weight(1f).testTag("save-next")) { Text("Save and next") }
        }
        Player360PrimaryButton(text = "Submit", onClick = onSubmit, enabled = state.canCreate)
        TextButton(onClick = onClose) { Text("Close") }
    }
}
