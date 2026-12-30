package com.clubviyo.player360.assessment

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.clubviyo.player360.core.data.api.PlayerSyncDto
import com.clubviyo.player360.core.data.api.SquadSummaryDto
import com.clubviyo.player360.core.data.feature.AssessmentDraft
import com.clubviyo.player360.core.data.feature.AssessmentRepository
import com.clubviyo.player360.core.data.feature.FeatureAccess
import com.clubviyo.player360.core.data.sync.SyncEngine
import com.clubviyo.player360.core.forms.FormEngine
import com.clubviyo.player360.core.forms.FormTemplate
import com.clubviyo.player360.core.forms.FormValue
import com.clubviyo.player360.feature.keepOrFirst
import dagger.hilt.android.lifecycle.HiltViewModel
import java.time.Instant
import javax.inject.Inject
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

enum class AssessmentMode { PLAYER_FIRST, PARAMETER_FIRST }

data class AssessmentHomeState(
    val loading: Boolean = true,
    val squads: List<SquadSummaryDto> = emptyList(),
    val selectedSquadId: String? = null,
    val templates: List<FormTemplate> = emptyList(),
    val selectedTemplateId: String? = null,
    val mode: AssessmentMode = AssessmentMode.PLAYER_FIRST,
    val players: List<PlayerSyncDto> = emptyList(),
    val drafts: Map<String, AssessmentDraft> = emptyMap(),
    val pendingPlayerIds: Set<String> = emptySet(),
    val canCreate: Boolean = false,
    val blockedReason: String? = null,
    val clubTimeZone: String? = null,
    val error: String? = null,
)

data class CaptureState(
    val template: FormTemplate,
    val player: PlayerSyncDto,
    val fieldIndex: Int,
    val values: Map<String, FormValue>,
    val issue: String? = null,
    val pending: Boolean = false,
    val savedAt: String? = null,
    val canCreate: Boolean = false,
    val clubTimeZone: String? = null,
    val message: String? = null,
)

@HiltViewModel
class RapidAssessmentViewModel @Inject constructor(
    private val featureAccess: FeatureAccess,
    private val assessmentRepository: AssessmentRepository,
    private val syncEngine: SyncEngine,
) : ViewModel() {
    private val _home = MutableStateFlow(AssessmentHomeState())
    val home: StateFlow<AssessmentHomeState> = _home
    private val _capture = MutableStateFlow<CaptureState?>(null)
    val capture: StateFlow<CaptureState?> = _capture
    private var templates: List<FormTemplate> = emptyList()
    private var refreshJob: Job? = null

    init {
        refresh()
    }

    fun refresh() {
        refreshJob?.cancel()
        refreshJob = viewModelScope.launch {
            _home.update { it.copy(loading = true) }
            runCatching { syncEngine.syncOnce() }
            val gate = featureAccess.current()
            val zone = gate.context?.club?.timezone
            if (!gate.can("performance.view") && !gate.can("players.view")) {
                _home.update {
                    it.copy(loading = false, blockedReason = "You do not have permission to view assessments.", clubTimeZone = zone)
                }
                return@launch
            }
            if (!gate.canReadCache()) {
                _home.update {
                    it.copy(
                        loading = false,
                        blockedReason = "Cached assessment forms expired. Connect to refresh. Unsent recordings are kept.",
                        clubTimeZone = zone,
                    )
                }
                return@launch
            }
            val config = assessmentRepository.config()
            templates = config?.templates?.upserts.orEmpty()
                .filter { it.kind == "assessment" && it.status == "active" && it.versionId.isNotBlank() }
                .mapNotNull { row -> config?.toFormTemplate(row) }
            val squads = gate.context?.squads.orEmpty()
            val squadId = squads.keepOrFirst(_home.value.selectedSquadId)
            val templateId = _home.value.selectedTemplateId ?: templates.firstOrNull()?.templateId
            val template = templates.firstOrNull { it.templateId == templateId }
            _home.update {
                it.copy(
                    loading = false,
                    squads = squads,
                    selectedSquadId = squadId,
                    templates = templates,
                    selectedTemplateId = template?.templateId,
                    canCreate = gate.can("performance.create"),
                    blockedReason = if (templates.isEmpty()) "No assessment templates are cached yet." else null,
                    clubTimeZone = zone,
                )
            }
            if (squadId != null && template != null) {
                combine(
                    assessmentRepository.observePlayers(squadId),
                    assessmentRepository.observeDrafts(),
                ) { players, drafts -> players to drafts }
                    .collect { (players, drafts) ->
                        val relevant = drafts.filter { it.squadId == squadId && it.templateId == template.templateId }
                            .groupBy { it.playerId }
                            .mapValues { (_, rows) -> rows.maxBy { it.updatedAt } }
                        _home.update { state ->
                            state.copy(
                                players = players,
                                drafts = relevant,
                                pendingPlayerIds = assessmentRepository.pendingPlayerIds(template.templateId),
                            )
                        }
                    }
            }
        }
    }

    fun selectSquad(squadId: String) {
        _home.update { it.copy(selectedSquadId = squadId) }
        refresh()
    }

    fun selectTemplate(templateId: String) {
        _home.update { it.copy(selectedTemplateId = templateId) }
        refresh()
    }

    fun selectMode(mode: AssessmentMode) {
        _home.update { it.copy(mode = mode) }
    }

    fun openPlayer(playerId: String) {
        val state = _home.value
        val template = templates.firstOrNull { it.templateId == state.selectedTemplateId } ?: return
        val player = state.players.firstOrNull { it.id == playerId } ?: return
        viewModelScope.launch {
            val existing = assessmentRepository.draftForPlayer(template.templateId, playerId)
            val pinned = existing?.restoredTemplate(template) ?: template
            val values = existing?.toValues().orEmpty()
            val firstOpen = pinned.fields.indexOfFirst { values[it.parameterId]?.isBlank() != false }
            _capture.value = CaptureState(
                template = pinned,
                player = player,
                fieldIndex = if (firstOpen < 0) 0 else firstOpen,
                values = values,
                pending = existing?.pending == true,
                savedAt = existing?.updatedAt,
                canCreate = state.canCreate,
                clubTimeZone = state.clubTimeZone,
            )
        }
    }

    fun openParameter(parameterId: String, playerId: String) {
        val state = _home.value
        val template = templates.firstOrNull { it.templateId == state.selectedTemplateId } ?: return
        val player = state.players.firstOrNull { it.id == playerId } ?: return
        viewModelScope.launch {
            val existing = assessmentRepository.draftForPlayer(template.templateId, playerId)
            val pinned = existing?.restoredTemplate(template) ?: template
            val values = existing?.toValues().orEmpty()
            val index = pinned.fields.indexOfFirst { it.parameterId == parameterId }.coerceAtLeast(0)
            _capture.value = CaptureState(
                template = pinned,
                player = player,
                fieldIndex = index,
                values = values,
                pending = existing?.pending == true,
                savedAt = existing?.updatedAt,
                canCreate = state.canCreate,
                clubTimeZone = state.clubTimeZone,
            )
        }
    }

    fun closeCapture() {
        _capture.value = null
    }

    fun changeValue(value: FormValue) {
        val current = _capture.value ?: return
        val nextValues = current.values + (value.parameterId to value)
        val next = current.copy(values = nextValues, issue = null, message = null)
        _capture.value = next
        persist(next)
    }

    fun saveAndNext() {
        val current = _capture.value ?: return
        val field = current.template.fields.getOrNull(current.fieldIndex) ?: return
        val issues = FormEngine.validate(current.template, current.values).filter { it.parameterId == field.parameterId }
        if (issues.isNotEmpty()) {
            _capture.value = current.copy(issue = issues.first().message)
            return
        }
        persist(current)
        val last = current.fieldIndex >= current.template.fields.lastIndex
        if (last) {
            _capture.value = current.copy(message = "Saved. Ready to submit.", savedAt = Instant.now().toString())
        } else {
            _capture.value = current.copy(fieldIndex = current.fieldIndex + 1, issue = null, savedAt = Instant.now().toString())
        }
    }

    fun previous() {
        _capture.update { current ->
            current?.copy(fieldIndex = (current.fieldIndex - 1).coerceAtLeast(0), issue = null)
        }
    }

    fun submit() {
        val current = _capture.value ?: return
        if (!current.canCreate) {
            _capture.value = current.copy(message = "You do not have permission to submit assessments.")
            return
        }
        if (!FormEngine.canSubmit(current.template, current.values)) {
            val issue = FormEngine.validate(current.template, current.values).firstOrNull()
            _capture.value = current.copy(issue = issue?.message ?: "Complete the required fields.")
            return
        }
        viewModelScope.launch {
            val squadId = _home.value.selectedSquadId ?: return@launch
            val existing = assessmentRepository.draft(squadId, current.template.templateVersionId, current.player.id)
                ?: assessmentRepository.draftForPlayer(current.template.templateId, current.player.id)
            val draft = (existing ?: AssessmentDraft(
                squadId = squadId,
                playerId = current.player.id,
                templateId = current.template.templateId,
                templateVersionId = current.template.templateVersionId,
                templateVersion = current.template.version,
                updatedAt = Instant.now().toString(),
            )).copy(
                templateVersionId = current.template.templateVersionId,
                templateVersion = current.template.version,
                templateName = current.template.name,
                values = current.values.toDraftValues(current.template),
                capturedFields = current.template.capturedFields(),
                updatedAt = Instant.now().toString(),
            )
            assessmentRepository.submit(draft, current.values.toSubmitValues(current.template))
            _capture.value = current.copy(pending = true, message = "Submitted. Waiting for the server.", savedAt = Instant.now().toString())
            _home.update { it.copy(pendingPlayerIds = it.pendingPlayerIds + current.player.id) }
        }
    }

    private fun persist(state: CaptureState) {
        val squadId = _home.value.selectedSquadId ?: return
        viewModelScope.launch {
            val existing = assessmentRepository.draft(squadId, state.template.templateVersionId, state.player.id)
                ?: assessmentRepository.draftForPlayer(state.template.templateId, state.player.id)
            assessmentRepository.saveDraft(
                AssessmentDraft(
                    squadId = squadId,
                    playerId = state.player.id,
                    templateId = state.template.templateId,
                    templateVersionId = state.template.templateVersionId,
                    templateVersion = state.template.version,
                    templateName = state.template.name,
                    values = state.values.toDraftValues(state.template),
                    capturedFields = state.template.capturedFields(),
                    updatedAt = Instant.now().toString(),
                    pending = existing?.pending == true,
                    clientTransactionId = existing?.clientTransactionId,
                    assessmentId = existing?.assessmentId,
                ),
            )
        }
    }
}
