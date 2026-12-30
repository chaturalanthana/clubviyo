package com.clubviyo.player360.feature

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.clubviyo.player360.core.data.api.CoachingDashboardResponse
import com.clubviyo.player360.core.data.api.OptionItemDto
import com.clubviyo.player360.core.data.api.PlayerSyncDto
import com.clubviyo.player360.core.data.api.SquadSummaryDto
import com.clubviyo.player360.core.data.api.TrainingSessionSyncDto
import com.clubviyo.player360.core.data.feature.AttendanceConflict
import com.clubviyo.player360.core.data.feature.AttendanceRepository
import com.clubviyo.player360.core.data.feature.AttendanceRow
import com.clubviyo.player360.core.data.feature.DashboardRepository
import com.clubviyo.player360.core.data.feature.FeatureAccess
import com.clubviyo.player360.core.data.feature.RegistryRepository
import com.clubviyo.player360.core.data.feature.UnconfirmedCount
import com.clubviyo.player360.core.data.offline.OfflineAccess
import com.clubviyo.player360.core.data.sync.SyncEngine
import dagger.hilt.android.lifecycle.HiltViewModel
import javax.inject.Inject
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class DashboardUiState(
    val loading: Boolean = true,
    val squads: List<SquadSummaryDto> = emptyList(),
    val selectedSquadId: String? = null,
    val dashboard: CoachingDashboardResponse? = null,
    val pendingMarks: Int = 0,
    val offlineAccess: OfflineAccess = OfflineAccess.FULL,
    val blockedReason: String? = null,
    val canViewMedical: Boolean = false,
    val timeZone: String = "Asia/Colombo",
)

@HiltViewModel
class DashboardViewModel @Inject constructor(
    private val featureAccess: FeatureAccess,
    private val dashboardRepository: DashboardRepository,
    private val syncEngine: SyncEngine,
) : ViewModel() {
    private val _state = MutableStateFlow(DashboardUiState())
    val state: StateFlow<DashboardUiState> = _state

    init {
        viewModelScope.launch {
            dashboardRepository.observePendingAttendance().collect { pending ->
                val selected = _state.value.selectedSquadId
                val squadPending = pending.count { selected == null || it.squadId == selected }
                _state.update { it.copy(pendingMarks = squadPending) }
            }
        }
        refresh()
    }

    fun refresh() {
        viewModelScope.launch {
            _state.update { it.copy(loading = true) }
            runCatching { syncEngine.syncOnce() }
            val gate = featureAccess.current()
            if (!gate.canReadCache()) {
                _state.update {
                    it.copy(
                        loading = false,
                        offlineAccess = gate.offlineAccess,
                        blockedReason = "Cached dashboard data expired. Connect to refresh. Unsent recordings are kept.",
                    )
                }
                return@launch
            }
            if (!gate.can("performance.view") && !gate.can("dashboard.view")) {
                _state.update {
                    it.copy(loading = false, blockedReason = "You do not have permission to view the dashboard.")
                }
                return@launch
            }
            val squads = gate.context?.squads.orEmpty()
            val selected = _state.value.selectedSquadId ?: squads.firstOrNull()?.id
            val dashboard = selected?.let { dashboardRepository.refresh(it) }
            _state.update {
                it.copy(
                    loading = false,
                    squads = squads,
                    selectedSquadId = selected,
                    dashboard = dashboard,
                    offlineAccess = gate.offlineAccess,
                    blockedReason = if (dashboard == null) "No dashboard figures are cached for this squad yet." else null,
                    canViewMedical = gate.canReadMedical() && gate.can("medical.view"),
                    timeZone = gate.context?.club?.timezone ?: "Asia/Colombo",
                )
            }
        }
    }

    fun selectSquad(squadId: String) {
        _state.update { it.copy(selectedSquadId = squadId) }
        refresh()
    }
}

data class RegistryUiState(
    val loading: Boolean = true,
    val query: String = "",
    val squadId: String? = null,
    val status: String? = null,
    val positionId: String? = null,
    val squads: List<SquadSummaryDto> = emptyList(),
    val players: List<PlayerSyncDto> = emptyList(),
    val positions: Map<String, String> = emptyMap(),
    val blockedReason: String? = null,
    val photoUrl: (String) -> String = { "" },
)

@HiltViewModel
class RegistryViewModel @Inject constructor(
    private val featureAccess: FeatureAccess,
    private val registryRepository: RegistryRepository,
    private val syncEngine: SyncEngine,
) : ViewModel() {
    private val _state = MutableStateFlow(RegistryUiState())
    val state: StateFlow<RegistryUiState> = _state
    private var allPlayers: List<PlayerSyncDto> = emptyList()

    init {
        viewModelScope.launch {
            runCatching { syncEngine.syncOnce() }
            val gate = featureAccess.current()
            if (!gate.can("players.view")) {
                _state.update { it.copy(loading = false, blockedReason = "You do not have permission to view players.") }
                return@launch
            }
            if (!gate.canReadCache()) {
                _state.update {
                    it.copy(loading = false, blockedReason = "Cached player data expired. Connect to refresh.")
                }
                return@launch
            }
            val positions = registryRepository.positions()
            registryRepository.observePlayers().collect { players ->
                allPlayers = players
                _state.update {
                    it.copy(
                        loading = false,
                        squads = gate.context?.squads.orEmpty(),
                        positions = positions,
                        photoUrl = registryRepository::photoUrl,
                        blockedReason = null,
                    )
                }
                applyFilters()
            }
        }
    }

    fun setQuery(query: String) {
        _state.update { it.copy(query = query) }
        applyFilters()
    }

    fun setSquad(squadId: String?) {
        _state.update { it.copy(squadId = squadId) }
        applyFilters()
    }

    fun setStatus(status: String?) {
        _state.update { it.copy(status = status) }
        applyFilters()
    }

    fun setPosition(positionId: String?) {
        _state.update { it.copy(positionId = positionId) }
        applyFilters()
    }

    private fun applyFilters() {
        val state = _state.value
        val filtered = allPlayers.filter { player ->
            val haystack = listOf(player.firstName, player.lastName, player.code, player.jerseyNumber.orEmpty())
                .joinToString(" ")
                .lowercase()
            val matchesQuery = state.query.isBlank() || haystack.contains(state.query.lowercase())
            val matchesSquad = state.squadId == null || player.squadId == state.squadId
            val matchesStatus = state.status == null || player.status == state.status
            val matchesPosition = state.positionId == null || player.positionId == state.positionId
            matchesQuery && matchesSquad && matchesStatus && matchesPosition
        }
        _state.update { it.copy(players = filtered) }
    }
}

data class AttendanceUiState(
    val loading: Boolean = true,
    val squads: List<SquadSummaryDto> = emptyList(),
    val selectedSquadId: String? = null,
    val sessions: List<TrainingSessionSyncDto> = emptyList(),
    val session: TrainingSessionSyncDto? = null,
    val rows: List<AttendanceRow> = emptyList(),
    val statuses: List<OptionItemDto> = emptyList(),
    val selectedPlayerIds: Set<String> = emptySet(),
    val canEdit: Boolean = false,
    val blockedReason: String? = null,
    val conflicts: List<AttendanceConflict> = emptyList(),
    val pendingCount: UnconfirmedCount = UnconfirmedCount(0, 0),
    val timeZone: String = "Asia/Colombo",
    val focusedPlayerId: String? = null,
)

@HiltViewModel
class AttendanceViewModel @Inject constructor(
    private val featureAccess: FeatureAccess,
    private val attendanceRepository: AttendanceRepository,
    private val syncEngine: SyncEngine,
) : ViewModel() {
    private val _state = MutableStateFlow(AttendanceUiState())
    val state: StateFlow<AttendanceUiState> = _state
    private var sessionsJob: Job? = null
    private var rowsJob: Job? = null

    init {
        refreshSessions()
        viewModelScope.launch {
            attendanceRepository.observeConflicts().collect { rows ->
                val details = rows.map { attendanceRepository.conflictDetail(it) }
                _state.update { it.copy(conflicts = details) }
            }
        }
    }

    fun refreshSessions() {
        sessionsJob?.cancel()
        sessionsJob = viewModelScope.launch {
            _state.update { it.copy(loading = true) }
            runCatching { syncEngine.syncOnce() }
            val gate = featureAccess.current()
            if (!gate.can("training.view")) {
                _state.update { it.copy(loading = false, blockedReason = "You do not have permission to view attendance.") }
                return@launch
            }
            val squads = gate.context?.squads.orEmpty()
            val selected = _state.value.selectedSquadId ?: squads.firstOrNull()?.id
            val statuses = attendanceRepository.statuses()
            if (selected == null) {
                _state.update {
                    it.copy(loading = false, squads = squads, statuses = statuses, canEdit = gate.can("training.edit"))
                }
                return@launch
            }
            attendanceRepository.observeSessions(selected).collect { entities ->
                _state.update {
                    it.copy(
                        loading = false,
                        squads = squads,
                        selectedSquadId = selected,
                        sessions = if (gate.canReadCache()) {
                            entities.mapNotNull { row -> attendanceRepository.decodeSession(row.json) }
                        } else {
                            emptyList()
                        },
                        statuses = statuses,
                        canEdit = gate.can("training.edit") && gate.canReadCache(),
                        timeZone = gate.context?.club?.timezone ?: "Asia/Colombo",
                        blockedReason = if (!gate.canReadCache()) {
                            "Session cache expired. Connect to refresh. Unsent recordings are kept."
                        } else {
                            null
                        },
                    )
                }
            }
        }
    }

    fun selectSquad(squadId: String) {
        _state.update { it.copy(selectedSquadId = squadId, sessions = emptyList()) }
        refreshSessions()
    }

    fun openSession(sessionId: String) {
        rowsJob?.cancel()
        rowsJob = viewModelScope.launch {
            val squadId = attendanceRepository.sessionSquadId(sessionId) ?: _state.value.selectedSquadId ?: return@launch
            val session = attendanceRepository.session(sessionId)
            attendanceRepository.observeRows(sessionId, squadId).collect { rows ->
                val serverPresent = rows.count { it.serverStatus == "present" }
                val pendingPresent = rows.count { it.pending && it.status == "present" && it.serverStatus != "present" }
                val pendingAway = rows.count { it.pending && it.serverStatus == "present" && it.status != "present" }
                _state.update {
                    it.copy(
                        session = session ?: it.session,
                        rows = rows,
                        pendingCount = com.clubviyo.player360.core.data.feature.AttendanceCounts.presentCount(
                            serverPresent = serverPresent,
                            pendingPresentNotOnServer = pendingPresent,
                            pendingChangedAwayFromPresent = pendingAway,
                        ),
                    )
                }
            }
        }
    }

    fun togglePlayer(playerId: String) {
        _state.update {
            val next = it.selectedPlayerIds.toMutableSet()
            if (!next.add(playerId)) next.remove(playerId)
            it.copy(
                selectedPlayerIds = next,
                focusedPlayerId = when {
                    playerId in next -> playerId
                    next.size == 1 -> next.first()
                    else -> next.firstOrNull()
                },
            )
        }
    }

    fun focusPlayer(playerId: String) {
        _state.update { it.copy(focusedPlayerId = playerId) }
    }

    fun mark(sessionId: String, playerId: String, status: String, remarks: String?) {
        viewModelScope.launch {
            if (!_state.value.canEdit) return@launch
            val squadId = attendanceRepository.sessionSquadId(sessionId) ?: return@launch
            attendanceRepository.mark(sessionId, squadId, playerId, status, remarks)
        }
    }

    fun markSelected(sessionId: String, status: String, remarks: String?) {
        viewModelScope.launch {
            if (!_state.value.canEdit) return@launch
            val squadId = attendanceRepository.sessionSquadId(sessionId) ?: return@launch
            attendanceRepository.markBulk(sessionId, squadId, _state.value.selectedPlayerIds.toList(), status, remarks)
            _state.update { it.copy(selectedPlayerIds = emptySet()) }
        }
    }

    fun keepServer(sessionId: String, playerId: String) {
        viewModelScope.launch {
            attendanceRepository.resolveConflictKeepServer(sessionId, playerId)
        }
    }

    fun keepLocal(conflict: AttendanceConflict) {
        viewModelScope.launch {
            val squadId = attendanceRepository.sessionSquadId(conflict.sessionId) ?: return@launch
            attendanceRepository.mark(
                conflict.sessionId,
                squadId,
                conflict.playerId,
                conflict.localStatus,
                conflict.localRemarks,
            )
        }
    }
}
