package com.clubviyo.player360.core.data.api

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject

@Serializable
data class ApiErrorBody(
    val code: String,
    val message: String,
    val correlationId: String,
    val fields: Map<String, String>? = null,
)

@Serializable
data class LoginRequest(
    val email: String,
    val password: String,
)

@Serializable
data class UserDto(
    val id: String,
    val email: String,
    val displayName: String,
    val mustChangePassword: Boolean = false,
)

@Serializable
data class MembershipDto(
    val tenantId: String,
    val tenantName: String,
    val roleId: String,
    val roleKey: String,
    val permissions: List<String> = emptyList(),
)

@Serializable
data class LoginResponse(
    val accessToken: String,
    val user: UserDto,
    val memberships: List<MembershipDto> = emptyList(),
    val tenantId: String? = null,
)

@Serializable
data class RefreshResponse(
    val accessToken: String,
)

@Serializable
data class MeResponse(
    val user: UserDto,
    val memberships: List<MembershipDto> = emptyList(),
)

@Serializable
data class ChangePasswordRequest(
    val currentPassword: String? = null,
    val newPassword: String,
)

@Serializable
data class OkResponse(
    val ok: Boolean = true,
)

@Serializable
data class ClubDto(
    val id: String,
    val name: String,
    val timezone: String,
)

@Serializable
data class MembershipContextDto(
    val roleId: String,
    val roleKey: String,
    val permissions: List<String> = emptyList(),
    val squadScope: String = "all",
)

@Serializable
data class SquadSummaryDto(
    val id: String,
    val code: String,
    val name: String,
    val seasonId: String? = null,
    val sportId: String? = null,
    val status: String = "active",
)

@Serializable
data class SeasonDto(
    val id: String,
    val code: String,
    val name: String,
    val startDate: String,
    val endDate: String,
    val status: String = "active",
)

@Serializable
data class OfflinePolicyDto(
    val normalAccessHours: Int = 72,
    val medicalAccessHours: Int = 24,
)

@Serializable
data class MeContextResponse(
    val user: UserDto,
    val club: ClubDto,
    val membership: MembershipContextDto,
    val squads: List<SquadSummaryDto> = emptyList(),
    val seasons: List<SeasonDto> = emptyList(),
    val offlinePolicy: OfflinePolicyDto = OfflinePolicyDto(),
    val serverTime: String,
)

@Serializable
data class IdListDelta<T>(
    val upserts: List<T> = emptyList(),
    val ids: List<String> = emptyList(),
)

@Serializable
data class NamedRecordDto(
    val id: String,
    val code: String,
    val name: String,
    val status: String = "active",
    val updatedAt: String? = null,
)

@Serializable
data class SportDto(
    val id: String,
    val code: String,
    val name: String,
    val status: String = "active",
    val updatedAt: String? = null,
)

@Serializable
data class MeasurementUnitDto(
    val id: String,
    val code: String,
    val name: String,
    val symbol: String? = null,
    val updatedAt: String? = null,
)

@Serializable
data class OptionItemDto(
    val id: String,
    val code: String,
    val label: String,
    val sortOrder: Int = 0,
    val status: String = "active",
    /** Null when the row was cached before the server sent this setting. */
    val countsTowardAttendance: Boolean? = null,
)

@Serializable
data class OptionSetDto(
    val id: String,
    val code: String,
    val name: String,
    val items: List<OptionItemDto> = emptyList(),
    val updatedAt: String? = null,
)

@Serializable
data class ParameterDto(
    val id: String,
    val code: String,
    val name: String,
    val versionId: String,
    val version: Int,
    val valueType: String,
    val unitId: String? = null,
    val optionSetId: String? = null,
    val sportId: String? = null,
    val status: String = "active",
    val minValue: Double? = null,
    val maxValue: Double? = null,
    val updatedAt: String? = null,
)

@Serializable
data class TemplateParameterRefDto(
    val parameterId: String,
    val parameterVersionId: String = "",
    val required: Boolean = false,
    val sortOrder: Int = 0,
)

@Serializable
data class TemplateDefinitionDto(
    val parameters: List<TemplateParameterRefDto> = emptyList(),
)

@Serializable
data class TemplateDto(
    val id: String,
    val code: String,
    val name: String,
    val kind: String,
    val versionId: String,
    val version: Int,
    val sportId: String? = null,
    val status: String = "active",
    val definition: TemplateDefinitionDto = TemplateDefinitionDto(),
    val updatedAt: String? = null,
)

@Serializable
data class SyncConfigResponse(
    val nextCursor: String? = null,
    val serverTime: String,
    val hasMore: Boolean = false,
    val sports: IdListDelta<SportDto> = IdListDelta(),
    val measurementUnits: IdListDelta<MeasurementUnitDto> = IdListDelta(),
    val optionSets: IdListDelta<OptionSetDto> = IdListDelta(),
    val parameters: IdListDelta<ParameterDto> = IdListDelta(),
    val templates: IdListDelta<TemplateDto> = IdListDelta(),
    val positions: IdListDelta<NamedRecordDto> = IdListDelta(),
    val ageGroups: IdListDelta<NamedRecordDto> = IdListDelta(),
    val venues: IdListDelta<NamedRecordDto> = IdListDelta(),
)

@Serializable
data class PlayerSyncDto(
    val id: String,
    val code: String,
    val firstName: String,
    val lastName: String,
    val dateOfBirth: String? = null,
    val positionId: String? = null,
    val squadId: String? = null,
    val jerseyNumber: String? = null,
    val status: String = "active",
    val photoUpdatedAt: String? = null,
    val updatedAt: String? = null,
    val medicalNotes: String? = null,
)

@Serializable
data class TrainingSessionSyncDto(
    val id: String,
    val squadId: String,
    val venueId: String? = null,
    val startsAt: String,
    val notes: String? = null,
    val updatedAt: String? = null,
)

@Serializable
data class AttendanceSyncDto(
    val id: String,
    val sessionId: String,
    val playerId: String,
    val status: String,
    val remarks: String? = null,
    val recordedBy: String? = null,
    val recordedAt: String? = null,
    val updatedAt: String? = null,
)

@Serializable
data class FixtureSyncDto(
    val id: String,
    val squadId: String? = null,
    val seasonId: String? = null,
    val opponentId: String? = null,
    val venueId: String? = null,
    val homeAway: String = "home",
    val kickoffAt: String,
    val status: String = "scheduled",
    val period: String? = null,
    val updatedAt: String? = null,
)

@Serializable
data class MatchSquadSyncDto(
    val id: String,
    val fixtureId: String,
    val playerId: String,
    val jerseyNumber: String? = null,
)

@Serializable
data class AvailabilitySyncDto(
    val id: String,
    val playerId: String,
    val status: String,
    val effectiveOn: String,
    val notes: String? = null,
    val updatedAt: String? = null,
)

@Serializable
data class InjurySyncDto(
    val id: String,
    val playerId: String,
    val injuryTypeId: String? = null,
    val occurredOn: String,
    val severity: String,
    val expectedReturnOn: String? = null,
    val notes: String? = null,
    val status: String = "open",
    val updatedAt: String? = null,
)

@Serializable
data class SyncSquadResponse(
    val squadId: String,
    val nextCursor: String? = null,
    val serverTime: String,
    val hasMore: Boolean = false,
    val players: IdListDelta<PlayerSyncDto> = IdListDelta(),
    val trainingSessions: IdListDelta<TrainingSessionSyncDto> = IdListDelta(),
    val attendance: IdListDelta<AttendanceSyncDto> = IdListDelta(),
    val fixtures: IdListDelta<FixtureSyncDto> = IdListDelta(),
    val matchSquad: IdListDelta<MatchSquadSyncDto> = IdListDelta(),
    val availability: IdListDelta<AvailabilitySyncDto> = IdListDelta(),
    val injuries: IdListDelta<InjurySyncDto> = IdListDelta(),
)

@Serializable
data class ClientTransactionDto(
    val clientTransactionId: String,
    val type: String,
    val occurredAt: String,
    val squadId: String? = null,
    val payload: JsonObject,
)

@Serializable
data class SyncTransactionsRequest(
    val transactions: List<ClientTransactionDto>,
)

@Serializable
data class TransactionErrorDto(
    val code: String,
    val message: String,
    val fields: Map<String, String>? = null,
)

@Serializable
data class TransactionConflictDto(
    val reason: String,
    val serverRecord: JsonObject? = null,
)

@Serializable
data class TransactionResultDto(
    val clientTransactionId: String,
    val status: String,
    val serverId: String? = null,
    val error: TransactionErrorDto? = null,
    val conflict: TransactionConflictDto? = null,
    val originalStatus: String? = null,
)

@Serializable
data class SyncTransactionsResponse(
    val results: List<TransactionResultDto> = emptyList(),
)

@Serializable
data class UpcomingFixtureDto(
    val id: String,
    val kickoffAt: String,
    val homeAway: String = "home",
    val status: String = "scheduled",
    val opponentId: String? = null,
    val opponentName: String? = null,
)

@Serializable
data class DashboardInjuryDto(
    val id: String,
    val playerId: String,
    val playerName: String = "",
    val occurredOn: String,
    val status: String = "open",
)

@Serializable
data class CoachingDashboardResponse(
    val squadId: String,
    val squadName: String,
    val playerCount: Int = 0,
    val availableCount: Int = 0,
    val unavailableCount: Int = 0,
    val attendanceRate: Int = 0,
    val averageAssessmentScore: Double = 0.0,
    val assessmentCount: Int = 0,
    val injuredCount: Int? = null,
    val upcomingFixtures: List<UpcomingFixtureDto> = emptyList(),
    val recentInjuries: List<DashboardInjuryDto> = emptyList(),
)

@Serializable
data class FixtureListItemDto(
    val id: String,
    val squadId: String? = null,
    val seasonId: String? = null,
    val opponentId: String? = null,
    val venueId: String? = null,
    val homeAway: String = "home",
    val kickoffAt: String,
    val status: String = "scheduled",
    val period: String? = null,
)

@Serializable
data class FixtureListResponse(
    val items: List<FixtureListItemDto> = emptyList(),
)

@Serializable
data class MatchEventDto(
    val id: String,
    val fixtureId: String,
    val playerId: String,
    val parameterId: String? = null,
    val parameterVersionId: String? = null,
    val eventCode: String? = null,
    val eventKind: String = "event",
    val reversesEventId: String? = null,
    val recordedBy: String? = null,
    val recordedAt: String? = null,
)

@Serializable
data class MatchEventsResponse(
    val items: List<MatchEventDto> = emptyList(),
    val score: Double = 0.0,
)

@Serializable
data class MatchRecorderDto(
    val id: String,
    val fixtureId: String,
    val userId: String,
)

@Serializable
data class MatchRecordersResponse(
    val items: List<MatchRecorderDto> = emptyList(),
)

@Serializable
data class MatchSquadResponse(
    val items: List<MatchSquadSyncDto> = emptyList(),
)

@Serializable
data class MatchEventPayload(
    val fixtureId: String,
    val playerId: String,
    val parameterVersionId: String? = null,
    val eventCode: String? = null,
    val recordedAt: String? = null,
)

@Serializable
data class MatchEventReversalPayload(
    val reversesClientTransactionId: String? = null,
    val reversesServerId: String? = null,
    val recordedAt: String? = null,
)

@Serializable
data class AttendanceUpsertPayload(
    val sessionId: String,
    val playerId: String,
    val status: String,
    val remarks: String? = null,
    val expectedUpdatedAt: String? = null,
)

@Serializable
data class AssessmentValuePayload(
    val parameterId: String,
    val parameterVersionId: String? = null,
    val numericValue: Double? = null,
    val textValue: String? = null,
    val booleanValue: Boolean? = null,
    val optionItemId: String? = null,
)

@Serializable
data class AssessmentSubmitPayload(
    val id: String? = null,
    val templateVersionId: String,
    val playerId: String,
    val notes: String? = null,
    val recordedAt: String? = null,
    val values: List<AssessmentValuePayload>,
)

@Serializable
data class PerformancePlayerDto(
    val id: String,
    val code: String,
    val firstName: String,
    val lastName: String,
    val squadId: String? = null,
    val jerseyNumber: String? = null,
    val positionId: String? = null,
    val status: String = "active",
    val hasPhoto: Boolean = false,
)

@Serializable
data class AssessmentValueDto(
    val parameterId: String,
    val parameterVersionId: String? = null,
    val numericValue: Double? = null,
    val textValue: String? = null,
    val booleanValue: Boolean? = null,
    val optionItemId: String? = null,
    val score: Double? = null,
)

@Serializable
data class AssessmentHistoryDto(
    val id: String,
    val templateId: String? = null,
    val templateVersionId: String? = null,
    val kind: String = "assessment",
    val notes: String? = null,
    val recordedAt: String,
    val totalScore: Double? = null,
    val values: List<AssessmentValueDto> = emptyList(),
)

@Serializable
data class MatchEventHistoryDto(
    val id: String,
    val fixtureId: String,
    val parameterId: String? = null,
    val parameterVersionId: String? = null,
    val eventCode: String? = null,
    val period: String? = null,
    val numericValue: Double? = null,
    val score: Double? = null,
    val eventKind: String? = null,
    val reversesEventId: String? = null,
    val recordedAt: String,
)

@Serializable
data class AvailabilityHistoryDto(
    val id: String,
    val status: String,
    val effectiveOn: String,
    val notes: String? = null,
    val recordedAt: String? = null,
    val updatedAt: String? = null,
)

@Serializable
data class InjuryHistoryDto(
    val id: String,
    val playerId: String,
    val injuryTypeId: String? = null,
    val occurredOn: String,
    val severity: String,
    val expectedReturnOn: String? = null,
    val notes: String? = null,
    val status: String = "open",
    val updatedAt: String? = null,
)

@Serializable
data class InjuryUpdateHistoryDto(
    val id: String,
    val injuryId: String,
    val playerId: String,
    val status: String? = null,
    val notes: String? = null,
    val recordedAt: String? = null,
)

@Serializable
data class PlayerPerformanceResponse(
    val player: PerformancePlayerDto,
    val assessments: List<AssessmentHistoryDto> = emptyList(),
    val matchEvents: List<MatchEventHistoryDto> = emptyList(),
    val matchScore: Double = 0.0,
    val availability: List<AvailabilityHistoryDto> = emptyList(),
    val injuries: List<InjuryHistoryDto> = emptyList(),
    val injuryUpdates: List<InjuryUpdateHistoryDto> = emptyList(),
)

@Serializable
data class AvailabilityUpsertPayload(
    val playerId: String,
    val status: String,
    val effectiveOn: String,
    val notes: String? = null,
    val id: String? = null,
    val expectedUpdatedAt: String? = null,
)

@Serializable
data class InjuryUpsertPayload(
    val playerId: String,
    val occurredOn: String,
    val id: String? = null,
    val injuryTypeId: String? = null,
    val severity: String? = null,
    val expectedReturnOn: String? = null,
    val notes: String? = null,
    val status: String? = null,
    val expectedUpdatedAt: String? = null,
)

object ApiHeaders {
    const val TENANT = "x-tenant-id"
    const val CORRELATION = "x-correlation-id"
    const val AUTHORIZATION = "Authorization"
}

object TransactionStatus {
    const val APPLIED = "applied"
    const val DUPLICATE = "duplicate"
    const val REJECTED = "rejected"
    const val CONFLICT = "conflict"
}

@Serializable
data class PageMeta(
    val limit: Int,
    val nextCursor: String? = null,
    val offset: Int? = null,
    val total: Int? = null,
    val hasMore: Boolean = false,
)

@Serializable
data class ListResponse<T>(
    val items: List<T>,
    val page: PageMeta,
    val sort: String,
    val filters: Map<String, String> = emptyMap(),
)

@Suppress("unused")
private val serialNameKeep = SerialName("keep")
