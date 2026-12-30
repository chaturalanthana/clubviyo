package com.clubviyo.player360.profile

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.clubviyo.player360.core.data.api.PlayerSyncDto
import com.clubviyo.player360.core.data.feature.FeatureAccess
import com.clubviyo.player360.core.data.feature.RegistryRepository
import com.clubviyo.player360.core.data.profile.ProfileRepository
import com.clubviyo.player360.core.data.profile.ProfileSnapshot
import com.clubviyo.player360.core.data.sync.SyncEngine
import com.clubviyo.player360.core.forms.FieldIssue
import com.clubviyo.player360.core.forms.FormEngine
import com.clubviyo.player360.core.forms.FormTemplate
import com.clubviyo.player360.core.forms.FormValue
import dagger.hilt.android.lifecycle.HiltViewModel
import javax.inject.Inject
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class ProfileUiState(
    val loading: Boolean = true,
    val snapshot: ProfileSnapshot? = null,
    val statuses: List<String> = emptyList(),
    val message: String? = null,
    val blockedReason: String? = null,
    val pinnedTemplate: FormTemplate? = null,
    val evaluationValues: Map<String, FormValue> = emptyMap(),
    val evaluationIssues: List<FieldIssue> = emptyList(),
    val evaluationNotes: String = "",
)

data class ProfileListUiState(
    val loading: Boolean = true,
    val players: List<PlayerSyncDto> = emptyList(),
    val timezone: String? = null,
    val blockedReason: String? = null,
)

@HiltViewModel
class ProfileListViewModel @Inject constructor(
    private val registryRepository: RegistryRepository,
    private val featureAccess: FeatureAccess,
) : ViewModel() {
    private val _state = MutableStateFlow(ProfileListUiState())
    val state: StateFlow<ProfileListUiState> = _state

    init {
        viewModelScope.launch {
            val gate = featureAccess.current()
            if (!gate.canReadCache()) {
                _state.value = ProfileListUiState(
                    loading = false,
                    blockedReason = "Cached player data expired. Connect to refresh. Unsent recordings are kept.",
                )
                return@launch
            }
            registryRepository.observePlayers().collect { players ->
                _state.value = ProfileListUiState(
                    loading = false,
                    players = players.sortedBy { it.lastName + it.firstName },
                    timezone = gate.context?.club?.timezone,
                )
            }
        }
    }
}

@HiltViewModel
class PlayerProfileViewModel @Inject constructor(
    private val profileRepository: ProfileRepository,
    private val syncEngine: SyncEngine,
    private val featureAccess: FeatureAccess,
) : ViewModel() {
    private val _state = MutableStateFlow(ProfileUiState())
    val state: StateFlow<ProfileUiState> = _state
    private var playerId: String? = null

    fun open(playerId: String) {
        if (this.playerId == playerId) return
        this.playerId = playerId
        viewModelScope.launch {
            profileRepository.observe(playerId).collect { snapshot ->
                _state.update { it.copy(loading = false, snapshot = snapshot) }
            }
        }
        refresh()
    }

    fun refresh() {
        val id = playerId ?: return
        viewModelScope.launch {
            _state.update { it.copy(loading = true) }
            runCatching { syncEngine.syncOnce() }
            val gate = featureAccess.current()
            if (!gate.canReadCache()) {
                val snapshot = profileRepository.snapshot(id)
                _state.update {
                    it.copy(
                        loading = false,
                        snapshot = snapshot,
                        blockedReason = "Cached player data expired. Connect to refresh. Unsent recordings are kept.",
                    )
                }
                return@launch
            }
            val snapshot = profileRepository.refresh(id)
            val statuses = profileRepository.availabilityStatuses()
            _state.update { it.copy(loading = false, snapshot = snapshot, statuses = statuses, blockedReason = null) }
        }
    }

    fun setAvailability(status: String, notes: String?) {
        val id = playerId ?: return
        viewModelScope.launch {
            profileRepository.recordAvailability(id, status, notes)
            _state.update { it.copy(snapshot = profileRepository.snapshot(id)) }
        }
    }

    fun recordInjury(severity: String, notes: String?) {
        val id = playerId ?: return
        viewModelScope.launch {
            runCatching { profileRepository.recordInjury(id, severity, notes) }
                .onFailure { error -> _state.update { it.copy(message = error.message) } }
            _state.update { it.copy(snapshot = profileRepository.snapshot(id)) }
        }
    }

    fun keepServerAvailability() {
        val id = playerId ?: return
        viewModelScope.launch {
            profileRepository.keepServerAvailability(id)
            _state.update { it.copy(snapshot = profileRepository.snapshot(id)) }
        }
    }

    fun retryAvailability() {
        val snapshot = _state.value.snapshot ?: return
        val status = snapshot.availability.firstOrNull()?.status ?: return
        setAvailability(status, snapshot.availability.firstOrNull()?.notes)
    }

    fun keepServerInjury(clientTransactionId: String) {
        val id = playerId ?: return
        viewModelScope.launch {
            profileRepository.keepServerInjury(clientTransactionId)
            _state.update { it.copy(snapshot = profileRepository.snapshot(id)) }
        }
    }

    fun startEvaluation(template: FormTemplate) {
        _state.update {
            it.copy(
                pinnedTemplate = template,
                evaluationValues = emptyMap(),
                evaluationIssues = FormEngine.validate(template, emptyMap()),
                evaluationNotes = "",
                message = null,
            )
        }
    }

    fun updateEvaluationValue(value: FormValue) {
        val template = _state.value.pinnedTemplate ?: return
        val values = _state.value.evaluationValues + (value.parameterId to value)
        _state.update {
            it.copy(
                evaluationValues = values,
                evaluationIssues = FormEngine.validate(template, values),
            )
        }
    }

    fun setEvaluationNotes(notes: String) {
        _state.update { it.copy(evaluationNotes = notes) }
    }

    fun cancelEvaluation() {
        _state.update {
            it.copy(pinnedTemplate = null, evaluationValues = emptyMap(), evaluationIssues = emptyList(), evaluationNotes = "")
        }
    }

    fun submitEvaluation() {
        val id = playerId ?: return
        val template = _state.value.pinnedTemplate ?: return
        val values = _state.value.evaluationValues
        if (!FormEngine.canSubmit(template, values)) {
            _state.update { it.copy(evaluationIssues = FormEngine.validate(template, values)) }
            return
        }
        viewModelScope.launch {
            runCatching {
                profileRepository.submitEvaluation(id, template, values, _state.value.evaluationNotes.ifBlank { null })
            }.onSuccess {
                _state.update {
                    it.copy(
                        pinnedTemplate = null,
                        evaluationValues = emptyMap(),
                        evaluationIssues = emptyList(),
                        evaluationNotes = "",
                        snapshot = profileRepository.snapshot(id),
                    )
                }
            }.onFailure { error ->
                _state.update { it.copy(message = error.message) }
            }
        }
    }
}
