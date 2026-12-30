package com.clubviyo.player360.feature

import androidx.compose.foundation.background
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Card
import androidx.compose.material3.Checkbox
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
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
import com.clubviyo.player360.core.data.api.CoachingDashboardResponse
import com.clubviyo.player360.core.data.api.OptionItemDto
import com.clubviyo.player360.core.data.api.PlayerSyncDto
import com.clubviyo.player360.core.data.api.SquadSummaryDto
import com.clubviyo.player360.core.data.api.TrainingSessionSyncDto
import com.clubviyo.player360.core.data.feature.AttendanceConflict
import com.clubviyo.player360.core.data.feature.AttendanceRow
import com.clubviyo.player360.core.data.feature.UnconfirmedCount
import com.clubviyo.player360.core.designsystem.theme.Lime500
import com.clubviyo.player360.core.designsystem.theme.Navy900
import com.clubviyo.player360.core.designsystem.theme.Warning

@Composable
fun DashboardRoute(viewModel: DashboardViewModel = hiltViewModel()) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    DashboardScreen(state = state, onSelectSquad = viewModel::selectSquad, onRefresh = viewModel::refresh)
}

@Composable
fun RegistryRoute(
    onOpenPlayer: (String) -> Unit = {},
    viewModel: RegistryViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    RegistryScreen(
        state = state,
        onQuery = viewModel::setQuery,
        onSquad = viewModel::setSquad,
        onStatus = viewModel::setStatus,
        onPosition = viewModel::setPosition,
        onOpenPlayer = onOpenPlayer,
    )
}

@Composable
fun AttendanceRoute(
    onOpenSession: (String) -> Unit,
    onOpenConflicts: () -> Unit,
    viewModel: AttendanceViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    AttendanceSessionListScreen(
        state = state,
        onSelectSquad = viewModel::selectSquad,
        onOpenSession = onOpenSession,
        onOpenConflicts = onOpenConflicts,
    )
}

@Composable
fun AttendanceSessionRoute(
    sessionId: String,
    viewModel: AttendanceViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    androidx.compose.runtime.LaunchedEffect(sessionId) { viewModel.openSession(sessionId) }
    AttendanceMarkScreen(
        state = state,
        sessionId = sessionId,
        onToggle = viewModel::togglePlayer,
        onMark = { playerId, status, remarks -> viewModel.mark(sessionId, playerId, status, remarks) },
        onMarkSelected = { status, remarks -> viewModel.markSelected(sessionId, status, remarks) },
    )
}

@Composable
fun AttendanceConflictRoute(viewModel: AttendanceViewModel = hiltViewModel()) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    AttendanceConflictScreen(
        conflicts = state.conflicts,
        onKeepServer = viewModel::keepServer,
        onKeepLocal = viewModel::keepLocal,
    )
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun DashboardScreen(
    state: DashboardUiState,
    onSelectSquad: (String) -> Unit,
    onRefresh: () -> Unit,
) {
    Column(
        Modifier.fillMaxSize().padding(16.dp).testTag("dashboard-screen"),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text("Coach dashboard", style = MaterialTheme.typography.headlineMedium)
        if (state.blockedReason != null && state.dashboard == null) {
            Text(state.blockedReason, modifier = Modifier.testTag("dashboard-blocked"))
            return
        }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            state.squads.forEach { squad ->
                FilterChip(
                    selected = squad.id == state.selectedSquadId,
                    onClick = { onSelectSquad(squad.id) },
                    label = { Text(squad.name) },
                )
            }
        }
        val dashboard = state.dashboard
        if (dashboard != null) {
            KpiCard("Players", dashboard.playerCount.toString(), confirmed = true)
            KpiCard("Available", dashboard.availableCount.toString(), confirmed = true)
            KpiCard("Unavailable", dashboard.unavailableCount.toString(), confirmed = true)
            KpiCard(
                "Attendance rate",
                "${dashboard.attendanceRate}%",
                confirmed = state.pendingMarks == 0,
            )
            KpiCard("Average assessment", dashboard.averageAssessmentScore.toString(), confirmed = true)
            if (state.canViewMedical && dashboard.injuredCount != null) {
                KpiCard("Open injuries", dashboard.injuredCount.toString(), confirmed = true)
            }
            if (state.pendingMarks > 0) {
                Text(
                    "Unconfirmed: ${state.pendingMarks} local attendance mark(s) not yet on the server.",
                    color = Warning,
                    modifier = Modifier.testTag("dashboard-unconfirmed"),
                )
            }
            Text("Upcoming fixtures", style = MaterialTheme.typography.titleMedium)
            dashboard.upcomingFixtures.forEach { fixture ->
                Text("${fixture.kickoffAt} · ${fixture.homeAway}")
            }
        }
        TextButton(onClick = onRefresh) { Text("Refresh") }
    }
}

@Composable
private fun KpiCard(label: String, value: String, confirmed: Boolean) {
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp)) {
            Text(label, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(value, style = MaterialTheme.typography.headlineSmall, color = Navy900)
            if (!confirmed) Text("Unconfirmed", color = Warning)
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun RegistryScreen(
    state: RegistryUiState,
    onQuery: (String) -> Unit,
    onSquad: (String?) -> Unit,
    onStatus: (String?) -> Unit,
    onPosition: (String?) -> Unit,
    onOpenPlayer: (String) -> Unit = {},
) {
    Column(Modifier.fillMaxSize().padding(16.dp).testTag("registry-screen")) {
        Text("Player registry", style = MaterialTheme.typography.headlineMedium)
        if (state.blockedReason != null) {
            Text(state.blockedReason, modifier = Modifier.testTag("registry-blocked"))
            return
        }
        OutlinedTextField(
            value = state.query,
            onValueChange = onQuery,
            label = { Text("Search name, code or jersey") },
            modifier = Modifier.fillMaxWidth().testTag("registry-search"),
        )
        Spacer(Modifier.height(8.dp))
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilterChip(selected = state.squadId == null, onClick = { onSquad(null) }, label = { Text("All squads") })
            state.squads.forEach { squad ->
                FilterChip(selected = state.squadId == squad.id, onClick = { onSquad(squad.id) }, label = { Text(squad.name) })
            }
        }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilterChip(selected = state.status == null, onClick = { onStatus(null) }, label = { Text("Any status") })
            listOf("active", "inactive").forEach { status ->
                FilterChip(selected = state.status == status, onClick = { onStatus(status) }, label = { Text(status) })
            }
        }
        if (state.positions.isNotEmpty()) {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(selected = state.positionId == null, onClick = { onPosition(null) }, label = { Text("Any position") })
                state.positions.forEach { (id, name) ->
                    FilterChip(selected = state.positionId == id, onClick = { onPosition(id) }, label = { Text(name) })
                }
            }
        }
        LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.testTag("registry-list")) {
            items(state.players, key = { it.id }) { player ->
                PlayerRow(player, state.positions[player.positionId], state.photoUrl(player.id), onOpenPlayer)
            }
        }
    }
}

@Composable
private fun PlayerRow(player: PlayerSyncDto, position: String?, photoUrl: String, onOpenPlayer: (String) -> Unit) {
    Card(Modifier.fillMaxWidth().clickable { onOpenPlayer(player.id) }.testTag("registry-player-${player.id}")) {
        Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
            AsyncImage(
                model = photoUrl,
                contentDescription = "${player.firstName} ${player.lastName}",
                modifier = Modifier.size(48.dp).clip(CircleShape).background(Lime500),
            )
            Column(Modifier.padding(start = 12.dp)) {
                Text("${player.firstName} ${player.lastName}", style = MaterialTheme.typography.titleMedium)
                Text(
                    listOfNotNull(player.code, player.jerseyNumber?.let { "#$it" }, position, player.status)
                        .joinToString(" · "),
                    style = MaterialTheme.typography.bodyMedium,
                )
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun AttendanceSessionListScreen(
    state: AttendanceUiState,
    onSelectSquad: (String) -> Unit,
    onOpenSession: (String) -> Unit,
    onOpenConflicts: () -> Unit,
) {
    Column(Modifier.fillMaxSize().padding(16.dp).testTag("attendance-list-screen")) {
        Text("Attendance", style = MaterialTheme.typography.headlineMedium)
        if (state.blockedReason != null && state.sessions.isEmpty()) {
            Text(state.blockedReason)
        }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            state.squads.forEach { squad ->
                FilterChip(
                    selected = squad.id == state.selectedSquadId,
                    onClick = { onSelectSquad(squad.id) },
                    label = { Text(squad.name) },
                )
            }
        }
        if (state.conflicts.isNotEmpty()) {
            TextButton(onClick = onOpenConflicts, modifier = Modifier.testTag("attendance-conflicts")) {
                Text("${state.conflicts.size} conflict(s) need a decision")
            }
        }
        LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            items(state.sessions, key = { it.id }) { session ->
                Card(Modifier.fillMaxWidth().clickable { onOpenSession(session.id) }.testTag("session-${session.id}")) {
                    Column(Modifier.padding(16.dp)) {
                        Text(session.startsAt, style = MaterialTheme.typography.titleMedium)
                        Text(session.notes ?: "Training session")
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun AttendanceMarkScreen(
    state: AttendanceUiState,
    sessionId: String,
    onToggle: (String) -> Unit,
    onMark: (String, String, String?) -> Unit,
    onMarkSelected: (String, String?) -> Unit,
) {
    var remarks by remember { mutableStateOf("") }
    Column(Modifier.fillMaxSize().padding(16.dp).testTag("attendance-mark-screen")) {
        Text(state.session?.startsAt ?: "Session", style = MaterialTheme.typography.headlineMedium)
        CountLine(state.pendingCount)
        OutlinedTextField(
            value = remarks,
            onValueChange = { remarks = it },
            label = { Text("Remarks for the next mark") },
            modifier = Modifier.fillMaxWidth().testTag("attendance-remarks"),
        )
        if (state.canEdit && state.selectedPlayerIds.isNotEmpty()) {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                state.statuses.forEach { status ->
                    AssistChip(
                        onClick = { onMarkSelected(status.code, remarks.ifBlank { null }) },
                        label = { Text("Mark selected ${status.label}") },
                    )
                }
            }
        }
        LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.weight(1f)) {
            items(state.rows, key = { it.player.id }) { row ->
                AttendancePlayerCard(
                    row = row,
                    statuses = state.statuses,
                    selected = row.player.id in state.selectedPlayerIds,
                    canEdit = state.canEdit,
                    onToggle = { onToggle(row.player.id) },
                    onMark = { status -> onMark(row.player.id, status, remarks.ifBlank { row.remarks }) },
                )
            }
        }
    }
}

@Composable
private fun CountLine(count: UnconfirmedCount) {
    val suffix = if (count.unconfirmed) " · unconfirmed" else ""
    Text(
        "Present ${count.displayed}$suffix",
        color = if (count.unconfirmed) Warning else MaterialTheme.colorScheme.onSurface,
        modifier = Modifier.testTag("attendance-count"),
    )
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun AttendancePlayerCard(
    row: AttendanceRow,
    statuses: List<OptionItemDto>,
    selected: Boolean,
    canEdit: Boolean,
    onToggle: () -> Unit,
    onMark: (String) -> Unit,
) {
    Card(Modifier.fillMaxWidth().testTag("player-${row.player.id}")) {
        Column(Modifier.padding(12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Checkbox(checked = selected, onCheckedChange = { onToggle() })
                Column {
                    Text("${row.player.firstName} ${row.player.lastName}", style = MaterialTheme.typography.titleMedium)
                    val status = row.status ?: "Not marked"
                    val pending = if (row.pending) " · pending" else ""
                    Text("$status$pending", modifier = Modifier.testTag("status-${row.player.id}"))
                    val remarksText = row.remarks
                    if (!remarksText.isNullOrBlank()) Text(remarksText)
                }
            }
            if (canEdit) {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    statuses.forEach { status ->
                        FilterChip(
                            selected = row.status == status.code,
                            onClick = { onMark(status.code) },
                            label = { Text(status.label) },
                        )
                    }
                }
            }
        }
    }
}

@Composable
fun AttendanceConflictScreen(
    conflicts: List<AttendanceConflict>,
    onKeepServer: (String, String) -> Unit,
    onKeepLocal: (AttendanceConflict) -> Unit,
) {
    Column(Modifier.fillMaxSize().padding(16.dp).testTag("attendance-conflict-screen")) {
        Text("Attendance conflicts", style = MaterialTheme.typography.headlineMedium)
        Text("Another coach recorded the same player. Choose which mark to keep.")
        LazyColumn(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            items(conflicts, key = { it.clientTransactionId }) { conflict ->
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(conflict.playerName, style = MaterialTheme.typography.titleMedium)
                        Text(conflict.reason)
                        Text("Your mark: ${conflict.localStatus}${conflict.localRemarks?.let { " · $it" }.orEmpty()}")
                        Text("Server mark: ${conflict.serverStatus ?: "unknown"}${conflict.serverRemarks?.let { " · $it" }.orEmpty()}")
                        Row {
                            TextButton(onClick = { onKeepServer(conflict.sessionId, conflict.playerId) }) {
                                Text("Keep server")
                            }
                            TextButton(onClick = { onKeepLocal(conflict) }) {
                                Text("Keep mine")
                            }
                        }
                    }
                }
            }
        }
    }
}

@Suppress("unused")
private val unusedSquad: SquadSummaryDto? = null
