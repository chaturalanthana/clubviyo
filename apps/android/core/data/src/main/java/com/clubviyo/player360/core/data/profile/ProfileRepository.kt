package com.clubviyo.player360.core.data.profile

import androidx.room.withTransaction
import com.clubviyo.player360.core.data.BuildConfig
import com.clubviyo.player360.core.data.api.AssessmentHistoryDto
import com.clubviyo.player360.core.data.api.AssessmentSubmitPayload
import com.clubviyo.player360.core.data.api.AssessmentValuePayload
import com.clubviyo.player360.core.data.api.AttendanceSyncDto
import com.clubviyo.player360.core.data.api.AvailabilityHistoryDto
import com.clubviyo.player360.core.data.api.AvailabilitySyncDto
import com.clubviyo.player360.core.data.api.AvailabilityUpsertPayload
import com.clubviyo.player360.core.data.api.InjuryHistoryDto
import com.clubviyo.player360.core.data.api.InjurySyncDto
import com.clubviyo.player360.core.data.api.InjuryUpsertPayload
import com.clubviyo.player360.core.data.api.MatchEventHistoryDto
import com.clubviyo.player360.core.data.api.Player360Api
import com.clubviyo.player360.core.data.api.PlayerPerformanceResponse
import com.clubviyo.player360.core.data.api.PlayerSyncDto
import com.clubviyo.player360.core.data.api.SyncConfigResponse
import com.clubviyo.player360.core.data.db.CachedPerformanceEntity
import com.clubviyo.player360.core.data.db.DatabaseProvider
import com.clubviyo.player360.core.data.db.LocalAvailabilityEntity
import com.clubviyo.player360.core.data.db.LocalInjuryEntity
import com.clubviyo.player360.core.data.db.OutboxEntity
import com.clubviyo.player360.core.data.db.OutboxStatus
import com.clubviyo.player360.core.data.feature.FeatureAccess
import com.clubviyo.player360.core.data.sync.SyncScheduler
import com.clubviyo.player360.core.forms.FormEngine
import com.clubviyo.player360.core.forms.FormTemplate
import com.clubviyo.player360.core.forms.FormValue
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.util.UUID
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.flowOf
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject

data class ProfileSnapshot(
    val player: PlayerSyncDto?,
    val photoUrl: String,
    val timezone: String,
    val attendance: List<AttendanceSyncDto>,
    val assessments: List<AssessmentHistoryDto>,
    val evaluations: List<AssessmentHistoryDto>,
    val matchEvents: List<MatchEventHistoryDto>,
    val matchScore: Double,
    val availability: List<AvailabilityHistoryDto>,
    val availabilityPending: Boolean,
    val availabilityConflict: String?,
    val injuries: List<InjuryHistoryDto>,
    val injuryPending: List<LocalInjuryEntity>,
    val canSeeMedical: Boolean,
    val canEditAvailability: Boolean,
    val canEditMedical: Boolean,
    val canSubmitEvaluation: Boolean,
    val evaluationTemplates: List<FormTemplate>,
    val pendingEvaluations: List<PendingEvaluation>,
)

data class PendingEvaluation(
    val clientTransactionId: String,
    val templateVersionId: String,
    val recordedAt: String,
    val status: String,
    val error: String?,
)

@Singleton
class ProfileRepository @Inject constructor(
    private val api: Player360Api,
    private val databaseProvider: DatabaseProvider,
    private val featureAccess: FeatureAccess,
    private val medicalCache: MedicalCache,
    private val json: Json,
    private val syncScheduler: SyncScheduler,
) {
    fun photoUrl(playerId: String): String =
        BuildConfig.API_BASE_URL.trimEnd('/') + "/v1/players/$playerId/photo"

    fun observe(playerId: String): Flow<ProfileSnapshot> {
        val db = databaseProvider.currentOrNull() ?: return flowOf(emptySnapshot(playerId))
        return combine(
            db.performanceCacheDao().observe(playerId),
            db.localAvailabilityDao().observe(playerId),
            db.localInjuryDao().observePlayer(playerId),
            db.outboxDao().observeAll(),
        ) { _, _, _, _ ->
            snapshot(playerId)
        }
    }

    suspend fun refresh(playerId: String): ProfileSnapshot {
        val gate = featureAccess.current()
        val db = databaseProvider.currentOrNull()
        if (db != null) medicalCache.enforce(db, medicalCache.canSeeMedical(gate))
        if (gate.can("performance.view") && gate.canReadCache()) {
            val response = runCatching { api.playerPerformance(playerId) }.getOrNull()
            val body = response?.body()
            if (response?.isSuccessful == true && body != null && db != null) {
                val stored = if (medicalCache.canSeeMedical(gate)) {
                    body
                } else {
                    body.copy(injuries = emptyList(), injuryUpdates = emptyList())
                }
                db.performanceCacheDao().put(
                    CachedPerformanceEntity(playerId, json.encodeToString(stored), System.currentTimeMillis()),
                )
            }
        }
        return snapshot(playerId)
    }

    suspend fun snapshot(playerId: String): ProfileSnapshot {
        val gate = featureAccess.current()
        val db = databaseProvider.currentOrNull() ?: return emptySnapshot(playerId)
        medicalCache.enforce(db, medicalCache.canSeeMedical(gate))
        if (!gate.canReadCache()) {
            val pendingInjuries = if (medicalCache.canSeeMedical(gate)) {
                db.localInjuryDao().forPlayer(playerId).filter { it.pending || it.conflictJson != null }
            } else {
                emptyList()
            }
            return emptySnapshot(playerId).copy(
                injuryPending = pendingInjuries,
                availabilityPending = db.localAvailabilityDao().get(playerId)?.pending == true,
                canSeeMedical = medicalCache.canSeeMedical(gate),
            )
        }
        val player = db.playerCacheDao().get(playerId)?.json?.let {
            runCatching { json.decodeFromString<PlayerSyncDto>(it) }.getOrNull()
        }
        val performance = db.performanceCacheDao().get(playerId)?.json?.let {
            runCatching { json.decodeFromString<PlayerPerformanceResponse>(it) }.getOrNull()
        }
        val attendance = db.attendanceCacheDao().historyForPlayer(playerId).mapNotNull {
            runCatching { json.decodeFromString<AttendanceSyncDto>(it.json) }.getOrNull()
        }
        val localAvailability = db.localAvailabilityDao().get(playerId)
        val availability = mergeAvailability(playerId, performance?.availability.orEmpty(), localAvailability, player?.squadId)
        val canSeeMedical = medicalCache.canSeeMedical(gate)
        val injuries = if (canSeeMedical) {
            mergeInjuries(playerId, performance?.injuries.orEmpty(), player?.squadId)
        } else {
            emptyList()
        }
        val pendingInjuries = if (canSeeMedical) {
            db.localInjuryDao().forPlayer(playerId).filter { it.pending || it.conflictJson != null }
        } else {
            emptyList()
        }
        return ProfileSnapshot(
            player = player ?: performance?.player?.let {
                PlayerSyncDto(
                    id = it.id,
                    code = it.code,
                    firstName = it.firstName,
                    lastName = it.lastName,
                    positionId = it.positionId,
                    squadId = it.squadId,
                    jerseyNumber = it.jerseyNumber,
                    status = it.status,
                )
            },
            photoUrl = photoUrl(playerId),
            timezone = gate.context?.club?.timezone ?: "UTC",
            attendance = attendance,
            assessments = performance?.assessments.orEmpty().filter { it.kind != "evaluation" },
            evaluations = performance?.assessments.orEmpty().filter { it.kind == "evaluation" },
            matchEvents = performance?.matchEvents.orEmpty(),
            matchScore = performance?.matchScore ?: 0.0,
            availability = availability,
            availabilityPending = localAvailability?.pending == true,
            availabilityConflict = localAvailability?.conflictJson,
            injuries = injuries,
            injuryPending = pendingInjuries,
            canSeeMedical = canSeeMedical,
            canEditAvailability = gate.can("performance.edit") && gate.canReadCache(),
            canEditMedical = canSeeMedical && gate.can("medical.edit"),
            canSubmitEvaluation = gate.can("performance.create") && gate.canReadCache(),
            evaluationTemplates = EvaluationCatalog.evaluationTemplates(cachedConfig()),
            pendingEvaluations = pendingEvaluations(playerId),
        )
    }

    suspend fun recordAvailability(playerId: String, status: String, notes: String?): String {
        val gate = featureAccess.current()
        if (!gate.canReadCache()) error("Cached player data expired. Connect to refresh. Unsent recordings are kept.")
        val db = databaseProvider.currentOrNull() ?: error("Open a user/club database before recording work.")
        val player = db.playerCacheDao().get(playerId)
        val timezone = featureAccess.current().context?.club?.timezone
        // An unsent edit hides anything pulled after it, so a correction keeps the version that edit was based on.
        val unsent = db.localAvailabilityDao().get(playerId)?.takeIf { it.pending }
        val latest = if (unsent == null) latestAvailability(playerId, player?.squadId) else null
        val serverId = if (unsent != null) unsent.serverId else latest?.id
        val expectedUpdatedAt = if (unsent != null) unsent.expectedUpdatedAt else latest?.updatedAt
        val clientTransactionId = UUID.randomUUID().toString()
        val payload = json.encodeToJsonElement(
            AvailabilityUpsertPayload(
                playerId = playerId,
                status = status,
                effectiveOn = clubToday(timezone),
                notes = notes,
                id = serverId,
                expectedUpdatedAt = expectedUpdatedAt,
            ),
        ).jsonObject
        db.withTransaction {
            db.localAvailabilityDao().upsert(
                LocalAvailabilityEntity(
                    playerId = playerId,
                    squadId = player?.squadId,
                    status = status,
                    effectiveOn = clubToday(timezone),
                    notes = notes,
                    serverId = serverId,
                    expectedUpdatedAt = expectedUpdatedAt,
                    clientTransactionId = clientTransactionId,
                    pending = true,
                    conflictJson = null,
                    updatedAtEpochMs = System.currentTimeMillis(),
                ),
            )
            enqueue(db, clientTransactionId, "availability.upsert", player?.squadId, payload, medical = false)
        }
        syncScheduler.enqueueNow()
        return clientTransactionId
    }

    suspend fun recordInjury(
        playerId: String,
        severity: String,
        notes: String?,
        injuryId: String? = null,
        status: String = "open",
    ): String {
        val gate = featureAccess.current()
        if (!medicalCache.canSeeMedical(gate) || !gate.can("medical.edit")) {
            error("Medical editing is not available.")
        }
        val db = databaseProvider.currentOrNull() ?: error("Open a user/club database before recording work.")
        val player = db.playerCacheDao().get(playerId)
        val timezone = gate.context?.club?.timezone
        val existing = injuryId?.let { id ->
            mergeInjuries(playerId, emptyList(), player?.squadId).firstOrNull { it.id == id }
        }
        val unsent = injuryId?.let { id ->
            db.localInjuryDao().forPlayer(playerId).filter { it.injuryId == id && it.pending }.maxByOrNull { it.updatedAtEpochMs }
        }
        val expectedUpdatedAt = if (unsent != null) unsent.expectedUpdatedAt else existing?.updatedAt
        val clientTransactionId = UUID.randomUUID().toString()
        val payload = json.encodeToJsonElement(
            InjuryUpsertPayload(
                playerId = playerId,
                occurredOn = existing?.occurredOn ?: clubToday(timezone),
                id = injuryId,
                severity = severity,
                notes = notes,
                status = status,
                expectedUpdatedAt = expectedUpdatedAt,
            ),
        ).jsonObject
        db.withTransaction {
            db.localInjuryDao().upsert(
                LocalInjuryEntity(
                    clientTransactionId = clientTransactionId,
                    playerId = playerId,
                    squadId = player?.squadId,
                    injuryId = injuryId,
                    occurredOn = existing?.occurredOn ?: clubToday(timezone),
                    severity = severity,
                    notes = notes,
                    status = status,
                    expectedUpdatedAt = expectedUpdatedAt,
                    pending = true,
                    conflictJson = null,
                    updatedAtEpochMs = System.currentTimeMillis(),
                ),
            )
            enqueue(db, clientTransactionId, "injury.upsert", player?.squadId, payload, medical = true)
        }
        syncScheduler.enqueueNow()
        return clientTransactionId
    }

    suspend fun submitEvaluation(
        playerId: String,
        template: FormTemplate,
        values: Map<String, FormValue>,
        notes: String?,
    ): String {
        val gate = featureAccess.current()
        if (!gate.can("performance.create") || !gate.canReadCache()) {
            error("Evaluations cannot be recorded right now.")
        }
        if (template.kind != "evaluation") {
            error("Coach evaluations must use an evaluation template.")
        }
        if (!FormEngine.canSubmit(template, values)) {
            error("This evaluation is not ready to submit.")
        }
        val db = databaseProvider.currentOrNull() ?: error("Open a user/club database before recording work.")
        val player = db.playerCacheDao().get(playerId)
        val clientTransactionId = UUID.randomUUID().toString()
        val payload = json.encodeToJsonElement(
            AssessmentSubmitPayload(
                id = clientTransactionId,
                templateVersionId = template.templateVersionId,
                playerId = playerId,
                notes = notes,
                recordedAt = Instant.now().toString(),
                values = template.fields.mapNotNull { field ->
                    val value = values[field.parameterId] ?: return@mapNotNull null
                    if (value.isBlank()) return@mapNotNull null
                    AssessmentValuePayload(
                        parameterId = field.parameterId,
                        parameterVersionId = field.parameterVersionId,
                        numericValue = value.numericValue,
                        textValue = value.textValue,
                        booleanValue = value.booleanValue,
                        optionItemId = value.optionItemId,
                    )
                },
            ),
        ).jsonObject
        enqueue(db, clientTransactionId, "evaluation.submit", player?.squadId, payload, medical = false)
        syncScheduler.enqueueNow()
        return clientTransactionId
    }

    suspend fun keepServerAvailability(playerId: String) {
        databaseProvider.currentOrNull()?.localAvailabilityDao()?.delete(playerId)
    }

    suspend fun keepServerInjury(clientTransactionId: String) {
        databaseProvider.currentOrNull()?.localInjuryDao()?.delete(clientTransactionId)
    }

    suspend fun availabilityStatuses(): List<String> {
        val config = cachedConfig()
        val items = config?.optionSets?.upserts
            ?.firstOrNull { it.code == "availability_status" }
            ?.items
            ?.filter { it.status == "active" }
            ?.sortedBy { it.sortOrder }
            ?.map { it.code }
            .orEmpty()
        return items.ifEmpty { listOf("available", "unavailable", "injured") }
    }

    private suspend fun mergeAvailability(
        playerId: String,
        remote: List<AvailabilityHistoryDto>,
        local: LocalAvailabilityEntity?,
        squadId: String?,
    ): List<AvailabilityHistoryDto> {
        val cached = cachedAvailability(playerId, squadId)
        // The profile and the squad are downloaded separately, so either copy can be the newer one.
        val history = (remote + cached.map {
            AvailabilityHistoryDto(it.id, it.status, it.effectiveOn, it.notes, updatedAt = it.updatedAt)
        })
            .groupBy { it.id }
            .map { (_, copies) -> copies.maxBy { it.updatedAt.orEmpty() } }
            .sortedByDescending { it.effectiveOn + it.updatedAt.orEmpty() }
        if (local == null) return history
        val overlay = AvailabilityHistoryDto(
            id = local.serverId ?: local.clientTransactionId,
            status = local.status,
            effectiveOn = local.effectiveOn,
            notes = local.notes,
            updatedAt = local.expectedUpdatedAt,
        )
        return listOf(overlay) + history.filterNot { it.id == overlay.id }
    }

    private suspend fun mergeInjuries(
        playerId: String,
        remote: List<InjuryHistoryDto>,
        squadId: String?,
    ): List<InjuryHistoryDto> {
        if (remote.isNotEmpty()) return remote
        return cachedInjuries(playerId, squadId)
    }

    private suspend fun latestAvailability(playerId: String, squadId: String?): AvailabilitySyncDto? =
        cachedAvailability(playerId, squadId).maxByOrNull { it.effectiveOn + (it.updatedAt ?: "") }

    private suspend fun cachedAvailability(playerId: String, squadId: String?): List<AvailabilitySyncDto> {
        val db = databaseProvider.currentOrNull() ?: return emptyList()
        val keys = squadId?.let { listOf("squad:$it:availability") }
            ?: db.playerCacheDao().all().mapNotNull { it.squadId }.distinct().map { "squad:$it:availability" }
        return keys.flatMap { key ->
            val blob = db.configCacheDao().get(key)?.json ?: return@flatMap emptyList()
            runCatching {
                json.parseToJsonElement(blob).jsonArray.map {
                    json.decodeFromJsonElement(AvailabilitySyncDto.serializer(), it)
                }
            }.getOrDefault(emptyList())
        }.filter { it.playerId == playerId }
    }

    private suspend fun cachedInjuries(playerId: String, squadId: String?): List<InjuryHistoryDto> {
        val db = databaseProvider.currentOrNull() ?: return emptyList()
        val keys = squadId?.let { listOf("squad:$it:injuries") }
            ?: db.playerCacheDao().all().mapNotNull { it.squadId }.distinct().map { "squad:$it:injuries" }
        return keys.flatMap { key ->
            val blob = db.configCacheDao().get(key)?.json ?: return@flatMap emptyList()
            runCatching {
                json.parseToJsonElement(blob).jsonArray.map {
                    json.decodeFromJsonElement(InjurySyncDto.serializer(), it)
                }
            }.getOrDefault(emptyList())
        }.filter { it.playerId == playerId }.map {
            InjuryHistoryDto(
                id = it.id,
                playerId = it.playerId,
                injuryTypeId = it.injuryTypeId,
                occurredOn = it.occurredOn,
                severity = it.severity,
                expectedReturnOn = it.expectedReturnOn,
                notes = it.notes,
                status = it.status,
                updatedAt = it.updatedAt,
            )
        }
    }

    private suspend fun pendingEvaluations(playerId: String): List<PendingEvaluation> {
        val db = databaseProvider.currentOrNull() ?: return emptyList()
        return db.outboxDao().byType("evaluation.submit").mapNotNull { row ->
            if (row.status == OutboxStatus.APPLIED || row.status == OutboxStatus.DUPLICATE) return@mapNotNull null
            val payload = runCatching {
                json.decodeFromString<AssessmentSubmitPayload>(row.payloadJson)
            }.getOrNull() ?: return@mapNotNull null
            if (payload.playerId != playerId) return@mapNotNull null
            PendingEvaluation(
                clientTransactionId = row.clientTransactionId,
                templateVersionId = payload.templateVersionId,
                recordedAt = payload.recordedAt ?: row.occurredAt,
                status = row.status,
                error = row.lastError,
            )
        }
    }

    private suspend fun cachedConfig(): SyncConfigResponse? {
        val row = databaseProvider.currentOrNull()?.configCacheDao()?.get("config") ?: return null
        return runCatching { json.decodeFromString<SyncConfigResponse>(row.json) }.getOrNull()
    }

    private suspend fun enqueue(
        db: com.clubviyo.player360.core.data.db.Player360Database,
        clientTransactionId: String,
        type: String,
        squadId: String?,
        payload: JsonObject,
        medical: Boolean,
    ) {
        db.outboxDao().upsert(
            OutboxEntity(
                clientTransactionId = clientTransactionId,
                type = type,
                occurredAt = Instant.now().toString(),
                squadId = squadId,
                payloadJson = json.encodeToString(JsonObject.serializer(), payload),
                containsMedical = medical,
                status = OutboxStatus.PENDING,
                lastError = null,
                serverResultJson = null,
                createdAtEpochMs = System.currentTimeMillis(),
            ),
        )
    }

    private fun clubToday(timezone: String?): String {
        val zone = runCatching { ZoneId.of(timezone?.takeIf { it.isNotBlank() } ?: "UTC") }
            .getOrDefault(ZoneId.of("UTC"))
        return LocalDate.now(zone).toString()
    }

    private fun emptySnapshot(playerId: String) = ProfileSnapshot(
        player = null,
        photoUrl = photoUrl(playerId),
        timezone = "UTC",
        attendance = emptyList(),
        assessments = emptyList(),
        evaluations = emptyList(),
        matchEvents = emptyList(),
        matchScore = 0.0,
        availability = emptyList(),
        availabilityPending = false,
        availabilityConflict = null,
        injuries = emptyList(),
        injuryPending = emptyList(),
        canSeeMedical = false,
        canEditAvailability = false,
        canEditMedical = false,
        canSubmitEvaluation = false,
        evaluationTemplates = emptyList(),
        pendingEvaluations = emptyList(),
    )
}
