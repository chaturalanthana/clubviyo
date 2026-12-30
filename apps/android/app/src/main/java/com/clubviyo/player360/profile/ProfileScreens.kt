package com.clubviyo.player360.profile

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import coil.compose.AsyncImage
import com.clubviyo.player360.core.data.api.PlayerSyncDto
import com.clubviyo.player360.core.data.profile.ProfileSnapshot
import com.clubviyo.player360.core.designsystem.component.Player360Card
import com.clubviyo.player360.core.designsystem.component.Player360PrimaryButton
import com.clubviyo.player360.core.designsystem.theme.Warning
import com.clubviyo.player360.core.designsystem.time.ClubDateTimes
import com.clubviyo.player360.core.forms.FormEngine
import com.clubviyo.player360.core.forms.ui.MetadataForm
import com.patrykandpatrick.vico.compose.cartesian.CartesianChartHost
import com.patrykandpatrick.vico.compose.cartesian.axis.HorizontalAxis
import com.patrykandpatrick.vico.compose.cartesian.axis.VerticalAxis
import com.patrykandpatrick.vico.compose.cartesian.layer.rememberLineCartesianLayer
import com.patrykandpatrick.vico.compose.cartesian.rememberCartesianChart
import com.patrykandpatrick.vico.compose.cartesian.data.CartesianChartModelProducer
import com.patrykandpatrick.vico.compose.cartesian.data.lineModel
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

@Composable
fun ProfileListRoute(
    onOpenPlayer: (String) -> Unit,
    viewModel: ProfileListViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    ProfileListScreen(state = state, onOpenPlayer = onOpenPlayer)
}

@Composable
fun ProfileListScreen(
    state: ProfileListUiState,
    onOpenPlayer: (String) -> Unit,
) {
    Column(Modifier.fillMaxSize().padding(16.dp).testTag("profile-list")) {
        Text("Player 360", style = MaterialTheme.typography.headlineMedium)
        Text("Open a player from this list or from the registry.", style = MaterialTheme.typography.bodyMedium)
        Spacer(Modifier.height(12.dp))
        state.blockedReason?.let { Text(it, modifier = Modifier.testTag("profile-list-blocked")) }
        state.players.forEach { player ->
            PlayerPickRow(player, onOpenPlayer)
            Spacer(Modifier.height(8.dp))
        }
    }
}

@Composable
private fun PlayerPickRow(player: PlayerSyncDto, onOpenPlayer: (String) -> Unit) {
    Player360Card(
        modifier = Modifier.fillMaxWidth().clickable { onOpenPlayer(player.id) }.testTag("profile-player-${player.id}"),
    ) {
        Column(Modifier.padding(12.dp)) {
            Text("${player.firstName} ${player.lastName}", style = MaterialTheme.typography.titleMedium)
            Text(listOfNotNull(player.code, player.jerseyNumber?.let { "#$it" }, player.status).joinToString(" · "))
        }
    }
}

@Composable
fun PlayerProfileRoute(
    playerId: String,
    viewModel: PlayerProfileViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    LaunchedEffect(playerId) { viewModel.open(playerId) }
    PlayerProfileScreen(
        state = state,
        onRefresh = viewModel::refresh,
        onAvailability = viewModel::setAvailability,
        onInjury = viewModel::recordInjury,
        onKeepServerAvailability = viewModel::keepServerAvailability,
        onRetryAvailability = viewModel::retryAvailability,
        onKeepServerInjury = viewModel::keepServerInjury,
        onStartEvaluation = viewModel::startEvaluation,
        onEvaluationValue = viewModel::updateEvaluationValue,
        onEvaluationNotes = viewModel::setEvaluationNotes,
        onSubmitEvaluation = viewModel::submitEvaluation,
        onCancelEvaluation = viewModel::cancelEvaluation,
    )
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun PlayerProfileScreen(
    state: ProfileUiState,
    onRefresh: () -> Unit,
    onAvailability: (String, String?) -> Unit,
    onInjury: (String, String?) -> Unit,
    onKeepServerAvailability: () -> Unit,
    onRetryAvailability: () -> Unit,
    onKeepServerInjury: (String) -> Unit,
    onStartEvaluation: (com.clubviyo.player360.core.forms.FormTemplate) -> Unit,
    onEvaluationValue: (com.clubviyo.player360.core.forms.FormValue) -> Unit,
    onEvaluationNotes: (String) -> Unit,
    onSubmitEvaluation: () -> Unit,
    onCancelEvaluation: () -> Unit,
) {
    val snapshot = state.snapshot
    val timezone = snapshot?.timezone
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp).testTag("player-profile"),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        val player = snapshot?.player
        if (!state.blockedReason.isNullOrBlank()) {
            Text(state.blockedReason, modifier = Modifier.testTag("profile-blocked"))
            snapshot?.injuryPending?.forEach { injury ->
                Text(
                    "Unsent ${injury.severity} injury kept on this phone.",
                    modifier = Modifier.testTag("injury-pending"),
                )
            }
            if (snapshot?.availabilityPending == true) {
                Text("Unsent availability change kept on this phone.", modifier = Modifier.testTag("availability-pending"))
            }
            return
        }
        if (snapshot == null || player == null) {
            Text(if (state.loading) "Loading player…" else "This player is not in the cached registry.")
            return
        }
        Player360Card(Modifier.fillMaxWidth()) {
            Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                AsyncImage(
                    model = snapshot.photoUrl,
                    contentDescription = "${player.firstName} ${player.lastName}",
                    modifier = Modifier.size(64.dp).clip(CircleShape),
                )
                Column(Modifier.padding(start = 12.dp)) {
                    Text("${player.firstName} ${player.lastName}", style = MaterialTheme.typography.headlineSmall)
                    Text(
                        listOfNotNull(player.code, player.jerseyNumber?.let { "#$it" }, player.status).joinToString(" · "),
                    )
                    player.dateOfBirth?.let { Text("Born ${ClubDateTimes.date(it, timezone)}") }
                }
            }
        }
        TextButton(onClick = onRefresh) { Text("Refresh") }
        if (!state.message.isNullOrBlank()) {
            Text(state.message, color = MaterialTheme.colorScheme.error)
        }

        Section("Attendance") {
            if (snapshot.attendance.isEmpty()) Text("No attendance recorded yet.")
            snapshot.attendance.forEach { row ->
                Text("${row.status} · session ${row.sessionId.take(8)}")
            }
        }

        Section("Assessments") {
            AssessmentTrend(snapshot)
            if (snapshot.assessments.isEmpty()) Text("No assessments yet.")
            snapshot.assessments.forEach { assessment ->
                Text(
                    "${ClubDateTimes.dateTime(assessment.recordedAt, timezone)} · score ${assessment.totalScore ?: "—"}",
                    modifier = Modifier.testTag("assessment-${assessment.id}"),
                )
            }
        }

        Section("Match performance") {
            Text("Match score ${snapshot.matchScore}")
            if (snapshot.matchEvents.isEmpty()) Text("No match events yet.")
            snapshot.matchEvents.forEach { event ->
                Text(
                    "${ClubDateTimes.dateTime(event.recordedAt, timezone)} · ${event.eventCode ?: event.eventKind ?: "event"}",
                )
            }
        }

        Section("Evaluations") {
            snapshot.pendingEvaluations.forEach { pending ->
                Text(
                    "Pending evaluation · ${ClubDateTimes.dateTime(pending.recordedAt, timezone)} · ${pending.status}",
                    color = Warning,
                    modifier = Modifier.testTag("evaluation-pending"),
                )
                pending.error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            }
            snapshot.evaluations.forEach { evaluation ->
                Text(
                    "${ClubDateTimes.dateTime(evaluation.recordedAt, timezone)} · version ${evaluation.templateVersionId?.take(8) ?: "—"} · score ${evaluation.totalScore ?: "—"}",
                    modifier = Modifier.testTag("evaluation-${evaluation.id}"),
                )
            }
            if (snapshot.evaluations.isEmpty() && snapshot.pendingEvaluations.isEmpty()) {
                Text("No coach evaluations yet.")
            }
            val pinned = state.pinnedTemplate
            if (pinned != null) {
                Text("${pinned.name} · version ${pinned.version}", style = MaterialTheme.typography.titleMedium)
                val progress = FormEngine.progress(pinned, state.evaluationValues)
                Text("Progress ${progress.first} of ${progress.second}")
                MetadataForm(
                    template = pinned,
                    values = state.evaluationValues,
                    issues = state.evaluationIssues,
                    onValueChange = onEvaluationValue,
                )
                OutlinedTextField(
                    value = state.evaluationNotes,
                    onValueChange = onEvaluationNotes,
                    label = { Text("Notes") },
                    modifier = Modifier.fillMaxWidth(),
                )
                Player360PrimaryButton(
                    text = "Submit evaluation",
                    onClick = onSubmitEvaluation,
                    enabled = FormEngine.canSubmit(pinned, state.evaluationValues),
                    modifier = Modifier.testTag("submit-evaluation"),
                )
                TextButton(onClick = onCancelEvaluation) { Text("Cancel") }
            } else if (snapshot.canSubmitEvaluation) {
                if (snapshot.evaluationTemplates.isEmpty()) {
                    Text("No evaluation templates are cached yet.")
                }
                snapshot.evaluationTemplates.forEach { template ->
                    TextButton(
                        onClick = { onStartEvaluation(template) },
                        modifier = Modifier.testTag("start-evaluation-${template.templateId}"),
                    ) { Text("Evaluate with ${template.name}") }
                }
            }
        }

        Section("Availability") {
            val latest = snapshot.availability.firstOrNull()
            if (latest != null) {
                Text("${latest.status} from ${ClubDateTimes.date(latest.effectiveOn, timezone)}")
                latest.notes?.let { Text(it) }
            } else {
                Text("No availability recorded yet.")
            }
            if (snapshot.availabilityPending) {
                Text("Availability change is waiting to sync.", color = Warning, modifier = Modifier.testTag("availability-pending"))
            }
            snapshot.availabilityConflict?.let { conflict ->
                Text(conflictReason(conflict), color = MaterialTheme.colorScheme.error, modifier = Modifier.testTag("availability-conflict"))
                conflictServerStatus(conflict)?.let { Text("On the server: $it", modifier = Modifier.testTag("availability-conflict-server")) }
                Row {
                    TextButton(onClick = onKeepServerAvailability) { Text("Keep server") }
                    TextButton(onClick = onRetryAvailability) { Text("Retry mine") }
                }
            }
            if (snapshot.canEditAvailability) {
                var notes by remember { mutableStateOf("") }
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    state.statuses.forEach { status ->
                        FilterChip(
                            selected = latest?.status == status,
                            onClick = { onAvailability(status, notes.ifBlank { null }) },
                            label = { Text(status) },
                            modifier = Modifier.testTag("availability-$status"),
                        )
                    }
                }
                OutlinedTextField(
                    value = notes,
                    onValueChange = { notes = it },
                    label = { Text("Availability notes") },
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            snapshot.availability.drop(1).forEach { row ->
                Text("${ClubDateTimes.date(row.effectiveOn, timezone)} · ${row.status}")
            }
        }

        if (snapshot.canSeeMedical) {
            Section("Injuries") {
                snapshot.injuryPending.forEach { injury ->
                    Text(
                        "Pending ${injury.severity} injury · ${ClubDateTimes.date(injury.occurredOn, timezone)}",
                        color = Warning,
                        modifier = Modifier.testTag("injury-pending"),
                    )
                    injury.conflictJson?.let {
                        Text(conflictReason(it), color = MaterialTheme.colorScheme.error, modifier = Modifier.testTag("injury-conflict"))
                        TextButton(onClick = { onKeepServerInjury(injury.clientTransactionId) }) { Text("Keep server injury") }
                    }
                }
                if (snapshot.injuries.isEmpty() && snapshot.injuryPending.isEmpty()) Text("No injuries recorded.")
                snapshot.injuries.forEach { injury ->
                    Text(
                        "${injury.severity} · ${injury.status} · ${ClubDateTimes.date(injury.occurredOn, timezone)}",
                        modifier = Modifier.testTag("injury-${injury.id}"),
                    )
                    injury.notes?.let { Text(it) }
                    injury.expectedReturnOn?.let { Text("Expected return ${ClubDateTimes.date(it, timezone)}") }
                }
                if (snapshot.canEditMedical) {
                    var notes by remember { mutableStateOf("") }
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        listOf("minor", "moderate", "severe").forEach { severity ->
                            FilterChip(
                                selected = false,
                                onClick = { onInjury(severity, notes.ifBlank { null }) },
                                label = { Text(severity) },
                                modifier = Modifier.testTag("injury-$severity"),
                            )
                        }
                    }
                    OutlinedTextField(
                        value = notes,
                        onValueChange = { notes = it },
                        label = { Text("Injury notes") },
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }
        }
    }
}

@Composable
private fun Section(title: String, content: @Composable () -> Unit) {
    Player360Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(title, style = MaterialTheme.typography.titleLarge)
            content()
        }
    }
}

@Composable
private fun AssessmentTrend(snapshot: ProfileSnapshot) {
    val scores = snapshot.assessments.mapNotNull { it.totalScore }.reversed()
    if (scores.size < 2) return
    val producer = remember { CartesianChartModelProducer() }
    LaunchedEffect(scores) {
        producer.runTransaction {
            lineModel { series(scores) }
        }
    }
    CartesianChartHost(
        chart = rememberCartesianChart(
            rememberLineCartesianLayer(),
            startAxis = VerticalAxis.rememberStart(),
            bottomAxis = HorizontalAxis.rememberBottom(),
        ),
        modelProducer = producer,
        modifier = Modifier.fillMaxWidth().height(180.dp).testTag("assessment-trend"),
    )
}

private fun conflictServerStatus(conflictJson: String): String? = runCatching {
    Json.parseToJsonElement(conflictJson).jsonObject["serverRecord"]?.jsonObject?.get("status")?.jsonPrimitive?.content
}.getOrNull()

private fun conflictReason(conflictJson: String): String {
    val reason = runCatching {
        Json.parseToJsonElement(conflictJson).jsonObject["reason"]?.jsonPrimitive?.content
    }.getOrNull()
    return reason ?: conflictJson
}
