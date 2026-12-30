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
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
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
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import coil.compose.AsyncImage
import com.clubviyo.player360.core.data.api.CoachingDashboardResponse
import com.clubviyo.player360.core.data.api.OptionItemDto
import com.clubviyo.player360.core.data.api.PlayerSyncDto
import com.clubviyo.player360.core.data.api.SquadSummaryDto
import com.clubviyo.player360.core.data.api.TrainingSessionSyncDto
import com.clubviyo.player360.core.data.api.UpcomingFixtureDto
import com.clubviyo.player360.core.data.feature.AttendanceConflict
import com.clubviyo.player360.core.data.feature.AttendanceRow
import com.clubviyo.player360.core.data.feature.UnconfirmedCount
import com.clubviyo.player360.core.designsystem.component.Player360Card
import com.clubviyo.player360.core.designsystem.theme.Lime500
import com.clubviyo.player360.core.designsystem.theme.Navy950
import com.clubviyo.player360.core.designsystem.theme.Warning
import com.clubviyo.player360.core.designsystem.time.ClubDateTimes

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
    onOpenConflicts: () -> Unit,
    viewModel: AttendanceViewModel = hiltViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    androidx.compose.runtime.LaunchedEffect(sessionId) { viewModel.openSession(sessionId) }
    AttendanceMarkScreen(
        state = state,
        sessionId = sessionId,
        onToggle = viewModel::togglePlayer,
        onFocus = viewModel::focusPlayer,
        onMark = { playerId, status, remarks -> viewModel.mark(sessionId, playerId, status, remarks) },
        onMarkSelected = { status, remarks -> viewModel.markSelected(sessionId, status, remarks) },
        onOpenConflicts = onOpenConflicts,
    )
}

@Composable
fun AttendanceConflictRoute(viewModel: AttendanceViewModel = hiltViewModel()) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    AttendanceConflictScreen(
        conflicts = state.conflicts,
        statuses = state.statuses,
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
    Surface(Modifier.fillMaxSize().testTag("dashboard-screen"), color = MaterialTheme.colorScheme.background) {
    Column(
        Modifier.fillMaxSize().padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text("Coach dashboard", style = MaterialTheme.typography.headlineMedium)
        if (state.blockedReason != null && state.dashboard == null) {
            Text(state.blockedReason, modifier = Modifier.testTag("dashboard-blocked"))
        } else {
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
            KpiGrid(dashboard, state.canViewMedical)
            if (state.pendingMarks > 0) {
                Text(
                    "Unconfirmed: ${state.pendingMarks} local attendance mark(s) not yet on the server.",
                    color = Warning,
                    modifier = Modifier.testTag("dashboard-unconfirmed"),
                )
            }
            Text("Upcoming fixtures", style = MaterialTheme.typography.titleMedium)
            if (dashboard.upcomingFixtures.isEmpty()) {
                Text("No upcoming fixtures.", color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            dashboard.upcomingFixtures.forEach { fixture ->
                FixtureRow(fixture, state.timeZone)
            }
        }
        TextButton(onClick = onRefresh) { Text("Refresh") }
        }
    }
    }
}

@Composable
private fun KpiGrid(dashboard: CoachingDashboardResponse, canViewMedical: Boolean) {
    val tiles = buildList {
        add("Players" to dashboard.playerCount.toString())
        add("Available" to dashboard.availableCount.toString())
        add("Unavailable" to dashboard.unavailableCount.toString())
        add("Attendance" to "${dashboard.attendanceRate}%")
        add("Assessment" to dashboard.averageAssessmentScore.toString())
        if (canViewMedical && dashboard.injuredCount != null) {
            add("Injuries" to dashboard.injuredCount.toString())
        }
    }
    Column(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.testTag("dashboard-kpis")) {
        tiles.chunked(2).forEach { pair ->
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                pair.forEach { (label, value) ->
                    KpiTile(label, value, Modifier.weight(1f))
                }
                if (pair.size == 1) Spacer(Modifier.weight(1f))
            }
        }
    }
}

@Composable
private fun KpiTile(label: String, value: String, modifier: Modifier = Modifier) {
    Player360Card(modifier) {
        Column(Modifier.padding(12.dp)) {
            Text(label, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(value, style = MaterialTheme.typography.headlineSmall, color = MaterialTheme.colorScheme.onSurface)
        }
    }
}

@Composable
private fun FixtureRow(fixture: UpcomingFixtureDto, timeZone: String) {
    val opponent = fixture.opponentName?.takeIf { it.isNotBlank() } ?: "Opponent TBC"
    val venue = if (fixture.homeAway.equals("away", ignoreCase = true)) "Away" else "Home"
    Player360Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(12.dp)) {
            Text("$venue vs $opponent", style = MaterialTheme.typography.titleMedium)
            Text(
                ClubDateTimes.dateTime(fixture.kickoffAt, timeZone),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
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
    Surface(Modifier.fillMaxSize().testTag("registry-screen"), color = MaterialTheme.colorScheme.background) {
    Column(Modifier.fillMaxSize().padding(16.dp)) {
        Text("Player registry", style = MaterialTheme.typography.headlineMedium)
        if (state.blockedReason != null) {
            Text(state.blockedReason, modifier = Modifier.testTag("registry-blocked"))
        } else {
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
            listOf("active" to "Active", "inactive" to "Inactive").forEach { (code, label) ->
                FilterChip(selected = state.status == code, onClick = { onStatus(code) }, label = { Text(label) })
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
        LazyColumn(verticalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.testTag("registry-list")) {
            items(state.players, key = { it.id }) { player ->
                PlayerRow(player, state.positions[player.positionId], state.photoUrl(player.id), onOpenPlayer)
            }
        }
        }
    }
    }
}

@Composable
private fun PlayerRow(player: PlayerSyncDto, position: String?, photoUrl: String, onOpenPlayer: (String) -> Unit) {
    Player360Card(Modifier.fillMaxWidth().clickable { onOpenPlayer(player.id) }.testTag("registry-player-${player.id}")) {
        Row(Modifier.padding(10.dp), verticalAlignment = Alignment.CenterVertically) {
            AsyncImage(
                model = photoUrl,
                contentDescription = "${player.firstName} ${player.lastName}",
                modifier = Modifier.size(40.dp).clip(CircleShape).background(Lime500),
            )
            Column(Modifier.padding(start = 12.dp)) {
                Text("${player.firstName} ${player.lastName}", style = MaterialTheme.typography.titleMedium)
                Text(
                    listOfNotNull(
                        player.code,
                        player.jerseyNumber?.let { "#$it" },
                        position,
                        playerStatusLabel(player.status),
                    ).joinToString(" · "),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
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
    Surface(Modifier.fillMaxSize().testTag("attendance-list-screen"), color = MaterialTheme.colorScheme.background) {
    Column(Modifier.fillMaxSize().padding(16.dp)) {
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
        ConflictsButton(state.conflicts.size, onOpenConflicts)
        LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            items(state.sessions, key = { it.id }) { session ->
                Player360Card(
                    Modifier.fillMaxWidth().clickable { onOpenSession(session.id) }.testTag("session-${session.id}"),
                ) {
                    Column(Modifier.padding(14.dp)) {
                        Text(sessionTitle(session), style = MaterialTheme.typography.titleMedium)
                        Text(
                            ClubDateTimes.dateTime(session.startsAt, state.timeZone),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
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
    onFocus: (String) -> Unit,
    onMark: (String, String, String?) -> Unit,
    onMarkSelected: (String, String?) -> Unit,
    onOpenConflicts: () -> Unit,
) {
    var remarksByPlayer by remember { mutableStateOf(mapOf<String, String>()) }
    val focusedId = state.focusedPlayerId ?: state.selectedPlayerIds.singleOrNull()
    val focusedName = state.rows.firstOrNull { it.player.id == focusedId }?.let {
        "${it.player.firstName} ${it.player.lastName}"
    }
    val remarks = focusedId?.let { remarksByPlayer[it] }.orEmpty()
    Surface(Modifier.fillMaxSize().testTag("attendance-mark-screen"), color = MaterialTheme.colorScheme.background) {
    Column(Modifier.fillMaxSize().padding(horizontal = 12.dp, vertical = 8.dp)) {
        Text(sessionTitle(state.session), style = MaterialTheme.typography.headlineMedium)
        Text(
            ClubDateTimes.dateTime(state.session?.startsAt, state.timeZone),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        CountLine(state.pendingCount)
        ConflictsButton(state.rows.count { it.conflictJson != null }, onOpenConflicts)
        OutlinedTextField(
            value = remarks,
            onValueChange = { value ->
                val id = focusedId ?: return@OutlinedTextField
                remarksByPlayer = remarksByPlayer + (id to value)
            },
            enabled = focusedId != null,
            singleLine = true,
            label = {
                Text(
                    when {
                        focusedName != null -> "Remarks for $focusedName"
                        state.selectedPlayerIds.size > 1 -> "Select one player to edit remarks"
                        else -> "Select a player to add remarks"
                    },
                )
            },
            modifier = Modifier.fillMaxWidth().padding(top = 8.dp).testTag("attendance-remarks"),
        )
        if (state.canEdit) {
            Text(
                if (state.selectedPlayerIds.isEmpty()) {
                    "Select players, then mark them together."
                } else {
                    "${state.selectedPlayerIds.size} selected"
                },
                style = MaterialTheme.typography.labelLarge,
                modifier = Modifier.padding(top = 8.dp).testTag("attendance-bulk-label"),
            )
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.testTag("attendance-bulk")) {
                state.statuses.forEach { status ->
                    Button(
                        onClick = {
                            val shared = remarks.takeIf { state.selectedPlayerIds.size == 1 && it.isNotBlank() }
                            onMarkSelected(status.code, shared)
                        },
                        enabled = state.selectedPlayerIds.isNotEmpty(),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = Lime500,
                            contentColor = Navy950,
                        ),
                    ) {
                        Text("Mark ${status.label}")
                    }
                }
            }
        }
        LazyColumn(
            verticalArrangement = Arrangement.spacedBy(4.dp),
            modifier = Modifier.weight(1f).padding(top = 8.dp),
        ) {
            items(state.rows, key = { it.player.id }) { row ->
                AttendancePlayerRow(
                    row = row,
                    statuses = state.statuses,
                    selected = row.player.id in state.selectedPlayerIds,
                    focused = row.player.id == focusedId,
                    canEdit = state.canEdit,
                    onToggle = {
                        onToggle(row.player.id)
                        onFocus(row.player.id)
                    },
                    onFocus = { onFocus(row.player.id) },
                    onMark = { status ->
                        onFocus(row.player.id)
                        val note = remarksByPlayer[row.player.id]?.ifBlank { null } ?: row.remarks
                        onMark(row.player.id, status, note)
                    },
                )
            }
        }
    }
    }
}

@Composable
private fun ConflictsButton(count: Int, onOpenConflicts: () -> Unit) {
    if (count == 0) return
    TextButton(onClick = onOpenConflicts, modifier = Modifier.testTag("attendance-conflicts")) {
        Text("$count conflict(s) need a decision")
    }
}

@Composable
private fun CountLine(count: UnconfirmedCount) {
    val suffix = if (count.unconfirmed) " · unconfirmed" else ""
    Text(
        "Attended ${count.displayed}$suffix",
        color = if (count.unconfirmed) Warning else MaterialTheme.colorScheme.onSurface,
        modifier = Modifier.testTag("attendance-count"),
    )
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun AttendancePlayerRow(
    row: AttendanceRow,
    statuses: List<OptionItemDto>,
    selected: Boolean,
    focused: Boolean,
    canEdit: Boolean,
    onToggle: () -> Unit,
    onFocus: () -> Unit,
    onMark: (String) -> Unit,
) {
    Player360Card(
        Modifier.fillMaxWidth().clickable(onClick = onFocus).testTag("player-${row.player.id}"),
        containerColor = if (focused) {
            MaterialTheme.colorScheme.surfaceContainerHigh
        } else {
            MaterialTheme.colorScheme.surface
        },
    ) {
        Column(Modifier.padding(horizontal = 4.dp, vertical = 2.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Checkbox(checked = selected, onCheckedChange = { onToggle() })
                Column(Modifier.weight(1f).padding(end = 8.dp)) {
                    Text(
                        "${row.player.firstName} ${row.player.lastName}",
                        style = MaterialTheme.typography.titleSmall,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    val status = statusLabel(row.status, statuses)
                    val pending = if (row.pending) " · pending" else ""
                    val remarksText = row.remarks?.takeIf { it.isNotBlank() }?.let { " · $it" }.orEmpty()
                    Text(
                        "$status$pending$remarksText",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.testTag("status-${row.player.id}"),
                    )
                    if (row.conflictJson != null) {
                        Text(
                            "Not saved. Another coach's mark is on the server: ${statusLabel(row.serverStatus, statuses)}.",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.error,
                            modifier = Modifier.testTag("conflict-${row.player.id}"),
                        )
                    }
                }
            }
            if (canEdit && focused) {
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                    modifier = Modifier.padding(start = 48.dp, bottom = 6.dp),
                ) {
                    statuses.forEach { status ->
                        FilterChip(
                            selected = row.status == status.code,
                            onClick = { onMark(status.code) },
                            label = { Text(status.label) },
                            modifier = Modifier.testTag("mark-${row.player.id}-${status.code}"),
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
    statuses: List<OptionItemDto> = emptyList(),
    onKeepServer: (String, String) -> Unit,
    onKeepLocal: (AttendanceConflict) -> Unit,
) {
    Surface(Modifier.fillMaxSize().testTag("attendance-conflict-screen"), color = MaterialTheme.colorScheme.background) {
    Column(Modifier.fillMaxSize().padding(16.dp)) {
        Text("Attendance conflicts", style = MaterialTheme.typography.headlineMedium)
        Text("Another coach recorded the same player. Choose which mark to keep.")
        LazyColumn(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            items(conflicts, key = { it.clientTransactionId }) { conflict ->
                Player360Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(conflict.playerName, style = MaterialTheme.typography.titleMedium)
                        Text(conflict.reason)
                        Text("Your mark: ${statusLabel(conflict.localStatus, statuses)}${conflict.localRemarks?.let { " · $it" }.orEmpty()}")
                        Text("Server mark: ${statusLabel(conflict.serverStatus, statuses)}${conflict.serverRemarks?.let { " · $it" }.orEmpty()}")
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
}

private fun sessionTitle(session: TrainingSessionSyncDto?): String =
    session?.notes?.takeIf { it.isNotBlank() } ?: "Training session"

private fun statusLabel(code: String?, statuses: List<OptionItemDto>): String {
    if (code.isNullOrBlank()) return "Not marked"
    return statuses.firstOrNull { it.code == code }?.label
        ?: code.replaceFirstChar { if (it.isLowerCase()) it.titlecase() else it.toString() }
}

private fun playerStatusLabel(status: String): String = when (status.lowercase()) {
    "active" -> "Active"
    "inactive" -> "Inactive"
    else -> status.replaceFirstChar { if (it.isLowerCase()) it.titlecase() else it.toString() }
}
