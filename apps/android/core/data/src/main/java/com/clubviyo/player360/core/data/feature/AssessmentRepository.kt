package com.clubviyo.player360.core.data.feature

import com.clubviyo.player360.core.data.api.AssessmentSubmitPayload
import com.clubviyo.player360.core.data.api.AssessmentValuePayload
import com.clubviyo.player360.core.data.api.PlayerSyncDto
import com.clubviyo.player360.core.data.api.SyncConfigResponse
import com.clubviyo.player360.core.data.api.TemplateDto
import com.clubviyo.player360.core.data.db.CachedConfigEntity
import com.clubviyo.player360.core.data.db.DatabaseProvider
import com.clubviyo.player360.core.data.db.OutboxStatus
import com.clubviyo.player360.core.data.sync.OutboxRepository
import java.time.Instant
import java.util.UUID
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.jsonObject

@Serializable
data class AssessmentDraftValue(
    val parameterId: String,
    val parameterVersionId: String,
    val numericValue: Double? = null,
    val textValue: String? = null,
    val booleanValue: Boolean? = null,
    val optionItemId: String? = null,
)

@Serializable
data class AssessmentCapturedOption(
    val id: String,
    val code: String,
    val label: String,
    val sortOrder: Int = 0,
)

@Serializable
data class AssessmentCapturedField(
    val parameterId: String,
    val parameterVersionId: String,
    val code: String,
    val name: String,
    val rawValueType: String,
    val required: Boolean,
    val sortOrder: Int,
    val minValue: Double? = null,
    val maxValue: Double? = null,
    val unitSymbol: String? = null,
    val options: List<AssessmentCapturedOption> = emptyList(),
)

@Serializable
data class AssessmentDraft(
    val squadId: String,
    val playerId: String,
    val templateId: String,
    val templateVersionId: String,
    val templateVersion: Int,
    val values: List<AssessmentDraftValue> = emptyList(),
    val capturedFields: List<AssessmentCapturedField> = emptyList(),
    val templateName: String = "",
    val notes: String? = null,
    val updatedAt: String,
    val pending: Boolean = false,
    val clientTransactionId: String? = null,
    val assessmentId: String? = null,
)

@Singleton
class AssessmentRepository @Inject constructor(
    private val databaseProvider: DatabaseProvider,
    private val json: Json,
    private val outboxRepository: OutboxRepository,
) {
    suspend fun config(): SyncConfigResponse? {
        val row = databaseProvider.currentOrNull()?.configCacheDao()?.get("config") ?: return null
        return runCatching { json.decodeFromString<SyncConfigResponse>(row.json) }.getOrNull()
    }

    suspend fun assessmentTemplates(): List<TemplateDto> =
        config()?.templates?.upserts.orEmpty().filter { it.kind == "assessment" && it.status == "active" }

    fun observePlayers(squadId: String): Flow<List<PlayerSyncDto>> {
        val db = databaseProvider.currentOrNull() ?: return flowOf(emptyList())
        return db.playerCacheDao().observeSquad(squadId).map { rows ->
            rows.mapNotNull { runCatching { json.decodeFromString<PlayerSyncDto>(it.json) }.getOrNull() }
        }
    }

    fun observeDrafts(): Flow<List<AssessmentDraft>> {
        val db = databaseProvider.currentOrNull() ?: return flowOf(emptyList())
        return db.configCacheDao().observePrefix(DRAFT_PREFIX).map { rows ->
            rows.mapNotNull { decodeDraft(it.json) }
        }
    }

    suspend fun draft(squadId: String, templateVersionId: String, playerId: String): AssessmentDraft? {
        val row = databaseProvider.currentOrNull()?.configCacheDao()?.get(draftKey(squadId, templateVersionId, playerId))
        return row?.json?.let { decodeDraft(it) }
    }

    suspend fun saveDraft(draft: AssessmentDraft) {
        val db = databaseProvider.currentOrNull() ?: return
        db.configCacheDao().put(
            CachedConfigEntity(
                collection = draftKey(draft.squadId, draft.templateVersionId, draft.playerId),
                json = json.encodeToString(draft),
                idsJson = "[]",
            ),
        )
    }

    suspend fun submit(draft: AssessmentDraft, values: List<AssessmentValuePayload>): String {
        val assessmentId = draft.assessmentId ?: UUID.randomUUID().toString()
        val recordedAt = Instant.now().toString()
        val payload = json.encodeToJsonElement(
            AssessmentSubmitPayload(
                id = assessmentId,
                templateVersionId = draft.templateVersionId,
                playerId = draft.playerId,
                notes = draft.notes,
                recordedAt = recordedAt,
                values = values,
            ),
        ).jsonObject
        val clientTransactionId = outboxRepository.enqueue(
            type = "assessment.submit",
            payload = payload,
            squadId = draft.squadId,
            containsMedical = false,
        )
        saveDraft(
            draft.copy(
                values = values.map {
                    AssessmentDraftValue(
                        parameterId = it.parameterId,
                        parameterVersionId = it.parameterVersionId.orEmpty(),
                        numericValue = it.numericValue,
                        textValue = it.textValue,
                        booleanValue = it.booleanValue,
                        optionItemId = it.optionItemId,
                    )
                },
                pending = true,
                clientTransactionId = clientTransactionId,
                assessmentId = assessmentId,
                updatedAt = recordedAt,
            ),
        )
        return clientTransactionId
    }

    suspend fun draftForPlayer(templateId: String, playerId: String): AssessmentDraft? {
        val db = databaseProvider.currentOrNull() ?: return null
        return db.configCacheDao().listPrefix(DRAFT_PREFIX).mapNotNull { decodeDraft(it.json) }
            .filter { it.templateId == templateId && it.playerId == playerId }
            .maxByOrNull { it.updatedAt }
    }

    suspend fun draftsFor(templateId: String): List<AssessmentDraft> {
        val db = databaseProvider.currentOrNull() ?: return emptyList()
        return db.configCacheDao().listPrefix(DRAFT_PREFIX).mapNotNull { decodeDraft(it.json) }
            .filter { it.templateId == templateId }
    }

    suspend fun pendingPlayerIds(templateId: String): Set<String> {
        val db = databaseProvider.currentOrNull() ?: return emptySet()
        val drafts = draftsFor(templateId).filter { it.pending }
        return drafts.filter { draft ->
            val status = draft.clientTransactionId?.let { db.outboxDao().get(it)?.status }
            status == null || status in setOf(
                OutboxStatus.PENDING,
                OutboxStatus.IN_FLIGHT,
                OutboxStatus.REJECTED,
                OutboxStatus.CONFLICT,
            )
        }.map { it.playerId }.toSet()
    }

    private fun decodeDraft(blob: String): AssessmentDraft? =
        runCatching { json.decodeFromString<AssessmentDraft>(blob) }.getOrNull()

    companion object {
        const val DRAFT_PREFIX = "assessment-draft:"

        fun draftKey(squadId: String, templateVersionId: String, playerId: String) =
            "$DRAFT_PREFIX$squadId:$templateVersionId:$playerId"
    }
}
