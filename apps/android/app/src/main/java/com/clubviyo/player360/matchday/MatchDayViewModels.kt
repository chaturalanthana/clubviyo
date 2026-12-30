package com.clubviyo.player360.matchday

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.clubviyo.player360.core.data.feature.FeatureAccess
import com.clubviyo.player360.core.data.feature.MatchDayBoard
import com.clubviyo.player360.core.data.feature.MatchDayCounts
import com.clubviyo.player360.core.data.feature.MatchDayFixture
import com.clubviyo.player360.core.data.feature.MatchDayRepository
import com.clubviyo.player360.core.data.feature.MatchDayCount
import com.clubviyo.player360.core.data.feature.MatchDayTile
import dagger.hilt.android.lifecycle.HiltViewModel
import javax.inject.Inject
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class MatchDayListUiState(
    val loading: Boolean = true,
    val fixtures: List<MatchDayFixture> = emptyList(),
    val timezone: String? = null,
    val blockedReason: String? = null,
)

data class MatchDayRecordUiState(
    val loading: Boolean = true,
    val board: MatchDayBoard? = null,
    val selectedPlayerId: String? = null,
    val counts: Map<String, MatchDayCount> = emptyMap(),
    val error: String? = null,
    val hapticNonce: Int = 0,
)

@HiltViewModel
class MatchDayListViewModel @Inject constructor(
    private val repository: MatchDayRepository,
    private val featureAccess: FeatureAccess,
) : ViewModel() {
    private val _state = MutableStateFlow(MatchDayListUiState())
    val state: StateFlow<MatchDayListUiState> = _state

    init {
        refresh()
    }

    fun refresh() {
        viewModelScope.launch {
            _state.update { it.copy(loading = true) }
            val gate = featureAccess.current()
            if (!gate.can("fixtures.view")) {
                _state.update {
                    it.copy(loading = false, blockedReason = "You do not have permission to view fixtures.")
                }
                return@launch
            }
            if (!gate.canReadCache()) {
                _state.update {
                    it.copy(
                        loading = false,
                        fixtures = emptyList(),
                        blockedReason = "Cached match data expired. Connect to refresh. Unsent recordings are kept.",
                    )
                }
                return@launch
            }
            runCatching { repository.sync() }
            val fixtures = repository.fixtures()
            _state.update {
                it.copy(
                    loading = false,
                    fixtures = fixtures,
                    timezone = gate.context?.club?.timezone,
                    blockedReason = if (fixtures.isEmpty()) "No fixtures are cached yet. Connect to sync." else null,
                )
            }
        }
    }
}

@HiltViewModel
class MatchDayRecordViewModel @Inject constructor(
    private val repository: MatchDayRepository,
) : ViewModel() {
    private val _state = MutableStateFlow(MatchDayRecordUiState())
    val state: StateFlow<MatchDayRecordUiState> = _state
    private var fixtureId: String = ""
    private var lastTapKey: String? = null
    private var lastTapAtMs: Long = 0

    fun open(fixtureId: String) {
        if (this.fixtureId == fixtureId && _state.value.board != null) return
        this.fixtureId = fixtureId
        viewModelScope.launch {
            repository.observeChanges(fixtureId).collect {
                publish(repository.board(fixtureId))
            }
        }
        refresh()
    }

    fun refresh() {
        viewModelScope.launch {
            _state.update { it.copy(loading = true, error = null) }
            runCatching { repository.refresh(fixtureId) }
            publish(repository.board(fixtureId), loading = false)
        }
    }

    fun selectPlayer(playerId: String) {
        _state.update { it.copy(selectedPlayerId = playerId) }
    }

    fun record(tile: MatchDayTile) {
        val playerId = _state.value.selectedPlayerId ?: return
        val key = "$playerId:${tile.code}"
        val now = System.currentTimeMillis()
        if (key == lastTapKey && now - lastTapAtMs < DUPLICATE_TAP_MS) return
        lastTapKey = key
        lastTapAtMs = now
        viewModelScope.launch {
            runCatching { repository.record(fixtureId, playerId, tile) }
                .onSuccess {
                    publish(repository.board(fixtureId), haptic = true)
                }
                .onFailure { error ->
                    _state.update { it.copy(error = error.message) }
                }
        }
    }

    fun undo() {
        viewModelScope.launch {
            runCatching { repository.undo(fixtureId) }
                .onSuccess { publish(repository.board(fixtureId), haptic = true) }
                .onFailure { error -> _state.update { it.copy(error = error.message) } }
        }
    }

    private fun publish(board: MatchDayBoard, loading: Boolean = false, haptic: Boolean = false) {
        val counts = board.players.flatMap { player ->
            board.tiles.map { tile ->
                "${player.player.id}:${tile.code}" to MatchDayCounts.count(
                    board.serverEvents,
                    board.localEvents,
                    player.player.id,
                    tile.code,
                )
            }
        }.toMap()
        _state.update {
            it.copy(
                loading = loading,
                board = board,
                counts = counts,
                hapticNonce = if (haptic) it.hapticNonce + 1 else it.hapticNonce,
            )
        }
    }

    companion object {
        const val DUPLICATE_TAP_MS = 450L
    }
}
