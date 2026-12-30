package com.clubviyo.player360.matchday

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.clubviyo.player360.core.data.feature.MatchDayCounts
import com.clubviyo.player360.core.data.feature.MatchDayCount
import com.clubviyo.player360.core.data.feature.MatchDayTile
import com.clubviyo.player360.core.designsystem.component.Player360Card
import com.clubviyo.player360.core.designsystem.component.Player360PrimaryButton
import com.clubviyo.player360.core.designsystem.theme.Lime500
import com.clubviyo.player360.core.designsystem.theme.Navy900
import com.clubviyo.player360.core.designsystem.theme.Warning
import com.clubviyo.player360.core.designsystem.time.ClubDateTimes

@Composable
fun MatchDayListRoute(
    onOpenFixture: (String) -> Unit,
    viewModel: MatchDayListViewModel = hiltViewModel(),
) {
    val state = viewModel.state.collectAsStateWithLifecycle().value
    MatchDayListScreen(state = state, onOpenFixture = onOpenFixture, onRefresh = viewModel::refresh)
}

@Composable
fun MatchDayRecordRoute(
    fixtureId: String,
    viewModel: MatchDayRecordViewModel = hiltViewModel(),
) {
    val state = viewModel.state.collectAsStateWithLifecycle().value
    LaunchedEffect(fixtureId) { viewModel.open(fixtureId) }
    MatchDayRecordScreen(
        state = state,
        onSelectPlayer = viewModel::selectPlayer,
        onRecord = viewModel::record,
        onUndo = viewModel::undo,
        onRefresh = viewModel::refresh,
    )
}

@Composable
fun MatchDayListScreen(
    state: MatchDayListUiState,
    onOpenFixture: (String) -> Unit,
    onRefresh: () -> Unit,
) {
    Column(
        Modifier.fillMaxSize().padding(16.dp).testTag("match-day-list"),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text("Match Day", style = MaterialTheme.typography.headlineMedium)
        Text(
            "Choose a fixture, then tap a jersey and an event.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        if (state.blockedReason != null && state.fixtures.isEmpty()) {
            Text(state.blockedReason, modifier = Modifier.testTag("match-day-empty"))
        }
        if (state.blockedReason != null && state.fixtures.isNotEmpty()) {
            Text(state.blockedReason, modifier = Modifier.testTag("match-day-blocked"))
        }
        LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.weight(1f)) {
            items(state.fixtures, key = { it.id }) { fixture ->
                Player360Card(
                    modifier = Modifier.fillMaxWidth().clickable { onOpenFixture(fixture.id) }.testTag("fixture-${fixture.id}"),
                ) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(
                            listOf(fixture.squadName, fixture.homeAway.replaceFirstChar { it.uppercase() })
                                .filter { it.isNotBlank() }
                                .joinToString(" · "),
                            style = MaterialTheme.typography.titleMedium,
                        )
                        Text(
                            ClubDateTimes.dateTime(fixture.kickoffAt, state.timezone),
                            style = MaterialTheme.typography.bodyLarge,
                        )
                        Text(fixture.status, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        }
        TextButton(onClick = onRefresh) { Text("Refresh") }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun MatchDayRecordScreen(
    state: MatchDayRecordUiState,
    onSelectPlayer: (String) -> Unit,
    onRecord: (MatchDayTile) -> Unit,
    onUndo: () -> Unit,
    onRefresh: () -> Unit,
) {
    val board = state.board
    val haptic = LocalHapticFeedback.current
    LaunchedEffect(state.hapticNonce) {
        if (state.hapticNonce > 0) haptic.performHapticFeedback(HapticFeedbackType.LongPress)
    }
    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp)
            .testTag("match-day-record"),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(board?.templateName ?: "Match Day", style = MaterialTheme.typography.headlineMedium)
        board?.fixture?.let { fixture ->
            Text(
                ClubDateTimes.dateTime(fixture.kickoffAt, board.timezone),
                style = MaterialTheme.typography.bodyLarge,
            )
        }
        if (!state.error.isNullOrBlank()) {
            Text(state.error, color = MaterialTheme.colorScheme.error)
        }
        val blockedReason = board?.blockedReason
        if (!blockedReason.isNullOrBlank()) {
            Text(blockedReason, modifier = Modifier.testTag("match-day-blocked"))
        }
        if (board == null || board.players.isEmpty()) {
            Text("No match squad is cached for this fixture.", modifier = Modifier.testTag("match-day-no-squad"))
        } else {
            FlowRow(
                modifier = Modifier.fillMaxWidth().testTag("jersey-grid"),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                board.players.forEach { row ->
                    val selected = state.selectedPlayerId == row.player.id
                    Box(
                        modifier = Modifier
                            .size(72.dp)
                            .clip(CircleShape)
                            .background(if (selected) Lime500 else Navy900)
                            .clickable { onSelectPlayer(row.player.id) }
                            .testTag("jersey-${row.jerseyNumber}"),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            row.jerseyNumber,
                            color = if (selected) Navy900 else Lime500,
                            fontWeight = FontWeight.Bold,
                            style = MaterialTheme.typography.titleLarge,
                        )
                    }
                }
            }
        }
        val selected = board?.players?.firstOrNull { it.player.id == state.selectedPlayerId }
        if (selected != null) {
            Text(
                "${selected.player.firstName} ${selected.player.lastName}",
                style = MaterialTheme.typography.titleMedium,
            )
        } else {
            Text("Select a player to record an event.", color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        board?.tiles.orEmpty().forEach { tile ->
            val count = selected?.let { state.counts["${it.player.id}:${tile.code}"] }
                ?: MatchDayCount(displayed = 0, serverValue = 0, unconfirmed = false)
            Player360Card(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable(enabled = selected != null && board?.canRecord == true) { onRecord(tile) }
                    .testTag("tile-${tile.code}"),
                containerColor = MaterialTheme.colorScheme.surfaceContainerHigh,
            ) {
                Row(
                    Modifier.fillMaxWidth().padding(20.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(tile.name, style = MaterialTheme.typography.headlineSmall)
                    Column(horizontalAlignment = Alignment.End) {
                        Text(
                            count.displayed.toString(),
                            style = MaterialTheme.typography.headlineMedium,
                            modifier = Modifier.testTag("count-${tile.code}"),
                        )
                        if (count.unconfirmed) {
                            Text("Unconfirmed", color = Warning, modifier = Modifier.testTag("unconfirmed-${tile.code}"))
                        }
                    }
                }
            }
        }
        if (board?.lastUndo != null) {
            Player360PrimaryButton(
                text = "Undo last event",
                onClick = onUndo,
                modifier = Modifier.testTag("match-day-undo"),
            )
        }
        TextButton(onClick = onRefresh) { Text("Refresh") }
        Spacer(Modifier.height(4.dp))
    }
}

@Suppress("unused")
private val countsKeep = MatchDayCounts
