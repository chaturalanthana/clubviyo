package com.clubviyo.player360.core.data.feature

import androidx.room.withTransaction
import com.clubviyo.player360.core.data.BuildConfig
import com.clubviyo.player360.core.data.api.AttendanceSyncDto
import com.clubviyo.player360.core.data.api.AttendanceUpsertPayload
import com.clubviyo.player360.core.data.api.CoachingDashboardResponse
import com.clubviyo.player360.core.data.api.OptionItemDto
import com.clubviyo.player360.core.data.api.Player360Api
import com.clubviyo.player360.core.data.api.PlayerSyncDto
import com.clubviyo.player360.core.data.api.SyncConfigResponse
import com.clubviyo.player360.core.data.api.TrainingSessionSyncDto
import com.clubviyo.player360.core.data.db.CachedAttendanceEntity
import com.clubviyo.player360.core.data.db.CachedDashboardEntity
import com.clubviyo.player360.core.data.db.DatabaseProvider
import com.clubviyo.player360.core.data.db.LocalAttendanceEntity
import com.clubviyo.player360.core.data.db.OutboxEntity
import com.clubviyo.player360.core.data.db.OutboxStatus
import com.clubviyo.player360.core.data.db.Player360Database
import com.clubviyo.player360.core.data.sync.SyncScheduler
import java.time.Instant
import java.util.UUID
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.jsonObject

data class RegistryPlayer(
    val player: PlayerSyncDto,
    val positionName: String?,
    val photoUrl: String,
)

data class AttendanceRow(
    val player: PlayerSyncDto,
    val status: String?,
    val remarks: String?,
    val pending: Boolean,
    val conflictJson: String?,
    val recordedBy: String?,
    val serverStatus: String? = null,
)

data class AttendanceConflict(
    val sessionId: String,
    val playerId: String,
    val playerName: String,
    val localStatus: String,
    val localRemarks: String?,
    val serverStatus: String?,
    val serverRemarks: String?,
    val reason: String,
    val clientTransactionId: String,
)

@Singleton
class DashboardRepository @Inject constructor(
    private val api: Player360Api,
    private val databaseProvider: DatabaseProvider,
    private val json: Json,
    private val featureAccess: FeatureAccess,
) {
    fun observe(squadId: String): Flow<CoachingDashboardResponse?> {
        val db = databaseProvider.currentOrNull() ?: return flowOf(null)
        return db.dashboardCacheDao().observe(squadId).map { row ->
            row?.json?.let { runCatching { json.decodeFromString<CoachingDashboardResponse>(it) }.getOrNull() }
        }
    }

    fun observePendingAttendance(): Flow<List<LocalAttendanceEntity>> {
        val db = databaseProvider.currentOrNull() ?: return flowOf(emptyList())
        return db.localAttendanceDao().observePending()
    }

    suspend fun refresh(squadId: String): CoachingDashboardResponse? {
        val gate = featureAccess.current()
        if (!gate.can("performance.view") && !gate.can("dashboard.view")) return null
        if (!gate.canReadCache() && gate.offlineAccess != com.clubviyo.player360.core.data.offline.OfflineAccess.FULL) {
            // Keep showing the last cached dashboard while the normal window is open.
        }
        if (!gate.canReadCache()) return observeCached(squadId)
        val response = runCatching { api.coachingDashboard(squadId) }.getOrNull()
        val body = response?.body()
        if (response?.isSuccessful == true && body != null) {
            val enriched = body.copy(upcomingFixtures = enrichFixtures(squadId, body.upcomingFixtures))
            databaseProvider.currentOrNull()?.dashboardCacheDao()?.put(
                CachedDashboardEntity(squadId, json.encodeToString(enriched), System.currentTimeMillis()),
            )
            return enriched
        }
        return observeCached(squadId)
    }

    private suspend fun enrichFixtures(
        squadId: String,
        fixtures: List<com.clubviyo.player360.core.data.api.UpcomingFixtureDto>,
    ): List<com.clubviyo.player360.core.data.api.UpcomingFixtureDto> {
        val fixtureRows = runCatching { api.fixtures() }.getOrNull()?.body()?.items.orEmpty()
            .filter { it.squadId == null || it.squadId == squadId }
            .associateBy { it.id }
        val opponents = runCatching { api.oppositionTeams() }.getOrNull()?.body()?.items.orEmpty()
            .associate { it.id to it.name }
        return fixtures.map { fixture ->
            val row = fixtureRows[fixture.id]
            val opponentId = fixture.opponentId ?: row?.opponentId
            fixture.copy(
                opponentId = opponentId,
                opponentName = fixture.opponentName ?: opponentId?.let { opponents[it] },
                homeAway = row?.homeAway ?: fixture.homeAway,
            )
        }
    }

    private suspend fun observeCached(squadId: String): CoachingDashboardResponse? {
        val row = databaseProvider.currentOrNull()?.dashboardCacheDao()?.get(squadId) ?: return null
        return runCatching { json.decodeFromString<CoachingDashboardResponse>(row.json) }.getOrNull()
    }
}

@Singleton
class RegistryRepository @Inject constructor(
    private val databaseProvider: DatabaseProvider,
    private val json: Json,
) {
    fun observePlayers(): Flow<List<PlayerSyncDto>> {
        val db = databaseProvider.currentOrNull() ?: return flowOf(emptyList())
        return db.playerCacheDao().observeAll().map { rows ->
            rows.mapNotNull { runCatching { json.decodeFromString<PlayerSyncDto>(it.json) }.getOrNull() }
        }
    }

    suspend fun positions(): Map<String, String> {
        val config = cachedConfig() ?: return emptyMap()
        return config.positions.upserts.associate { it.id to it.name }
    }

    fun photoUrl(playerId: String): String =
        BuildConfig.API_BASE_URL.trimEnd('/') + "/v1/players/$playerId/photo"

    suspend fun purgeRemoved(squadId: String, currentIds: List<String>) {
        val db = databaseProvider.currentOrNull() ?: return
        if (currentIds.isEmpty()) db.playerCacheDao().clearSquad(squadId)
        else db.playerCacheDao().purgeMissingInSquad(squadId, currentIds)
    }

    private suspend fun cachedConfig(): SyncConfigResponse? {
        val row = databaseProvider.currentOrNull()?.configCacheDao()?.get("config") ?: return null
        return runCatching { json.decodeFromString<SyncConfigResponse>(row.json) }.getOrNull()
    }
}

@Singleton
class AttendanceRepository @Inject constructor(
    private val databaseProvider: DatabaseProvider,
    private val json: Json,
    private val syncScheduler: SyncScheduler,
    private val featureAccess: FeatureAccess,
) {
    fun observeSessions(squadId: String) =
        databaseProvider.currentOrNull()?.sessionCacheDao()?.observeSquad(squadId)
            ?: flowOf(emptyList())

    fun decodeSession(jsonBlob: String): TrainingSessionSyncDto? =
        runCatching { json.decodeFromString<TrainingSessionSyncDto>(jsonBlob) }.getOrNull()

    fun observeRows(sessionId: String, squadId: String): Flow<List<AttendanceRow>> {
        val db = databaseProvider.currentOrNull() ?: return flowOf(emptyList())
        return combine(
            db.playerCacheDao().observeSquad(squadId),
            db.attendanceCacheDao().observeSession(sessionId),
            db.localAttendanceDao().observeSession(sessionId),
        ) { players, server, local ->
            val serverByPlayer = server.associate { row ->
                row.playerId to runCatching { json.decodeFromString<AttendanceSyncDto>(row.json) }.getOrNull()
            }
            val localByPlayer = local.associateBy { it.playerId }
            players.mapNotNull { cached ->
                val player = runCatching { json.decodeFromString<PlayerSyncDto>(cached.json) }.getOrNull()
                    ?: return@mapNotNull null
                val overlay = localByPlayer[player.id]
                val remote = serverByPlayer[player.id]
                AttendanceRow(
                    player = player,
                    status = overlay?.status ?: remote?.status,
                    remarks = overlay?.remarks ?: remote?.remarks,
                    pending = overlay?.pending == true,
                    conflictJson = overlay?.conflictJson,
                    recordedBy = remote?.recordedBy,
                    serverStatus = remote?.status,
                )
            }.sortedBy { it.player.lastName + it.player.firstName }
        }
    }

    fun observeConflicts(): Flow<List<LocalAttendanceEntity>> =
        databaseProvider.currentOrNull()?.localAttendanceDao()?.observeConflicts() ?: flowOf(emptyList())

    fun observeStatusRule(): Flow<AttendanceStatusRule> {
        val db = databaseProvider.currentOrNull() ?: return flowOf(AttendanceStatusRule())
        return db.configCacheDao().observe("config")
            .map { row ->
                AttendanceStatusRule.from(
                    row?.json?.let { runCatching { json.decodeFromString<SyncConfigResponse>(it) }.getOrNull() },
                )
            }
            .distinctUntilChanged()
    }

    suspend fun statuses(): List<OptionItemDto> {
        val configRow = databaseProvider.currentOrNull()?.configCacheDao()?.get("config")
        val config = configRow?.json?.let { runCatching { json.decodeFromString<SyncConfigResponse>(it) }.getOrNull() }
        val items = config?.optionSets?.upserts
            ?.firstOrNull { it.code == ATTENDANCE_STATUS_SET }
            ?.items
            ?.filter { it.status == "active" }
            ?.sortedBy { it.sortOrder }
            .orEmpty()
        if (items.isNotEmpty()) return items
        return listOf(
            OptionItemDto("present", "present", "Present", 0),
            OptionItemDto("absent", "absent", "Absent", 1),
            OptionItemDto("excused", "excused", "Excused", 2),
        )
    }

    suspend fun mark(
        sessionId: String,
        squadId: String,
        playerId: String,
        status: String,
        remarks: String?,
    ): String {
        val gate = featureAccess.current()
        if (!gate.canReadCache()) error("Session cache expired. Connect to refresh. Unsent recordings are kept.")
        val db = databaseProvider.currentOrNull()
            ?: error("Open a user/club database before recording work.")
        val clientTransactionId = UUID.randomUUID().toString()
        val occurredAt = Instant.now().toString()
        val expectedUpdatedAt = seenUpdatedAt(db, sessionId, playerId)
        val payload = json.encodeToJsonElement(
            AttendanceUpsertPayload(sessionId, playerId, status, remarks, expectedUpdatedAt),
        ).jsonObject
        db.withTransaction {
            db.localAttendanceDao().upsert(
                LocalAttendanceEntity(
                    sessionId = sessionId,
                    playerId = playerId,
                    squadId = squadId,
                    status = status,
                    remarks = remarks,
                    clientTransactionId = clientTransactionId,
                    pending = true,
                    conflictJson = null,
                    updatedAtEpochMs = System.currentTimeMillis(),
                ),
            )
            db.outboxDao().upsert(
                OutboxEntity(
                    clientTransactionId = clientTransactionId,
                    type = "attendance.upsert",
                    occurredAt = occurredAt,
                    squadId = squadId,
                    payloadJson = json.encodeToString(JsonObject.serializer(), payload),
                    containsMedical = false,
                    status = OutboxStatus.PENDING,
                    lastError = null,
                    serverResultJson = null,
                    createdAtEpochMs = System.currentTimeMillis(),
                ),
            )
        }
        syncScheduler.enqueueNow()
        return clientTransactionId
    }

    /**
     * The version of the server's mark the coach has seen. An unsent mark hides anything pulled after it,
     * so a correction keeps that mark's version and another coach's newer mark still conflicts.
     */
    private suspend fun seenUpdatedAt(db: Player360Database, sessionId: String, playerId: String): String? {
        val unsent = db.localAttendanceDao().forSession(sessionId).firstOrNull { it.playerId == playerId && it.pending }
        if (unsent != null) {
            val payload = db.outboxDao().get(unsent.clientTransactionId)?.payloadJson ?: return null
            return json.decodeFromString<AttendanceUpsertPayload>(payload).expectedUpdatedAt
        }
        val cached = db.attendanceCacheDao().forPlayer(sessionId, playerId)?.json ?: return null
        return runCatching { json.decodeFromString<AttendanceSyncDto>(cached).updatedAt }.getOrNull()
    }

    suspend fun markBulk(
        sessionId: String,
        squadId: String,
        playerIds: List<String>,
        status: String,
        remarks: String?,
    ) {
        playerIds.forEach { playerId ->
            mark(sessionId, squadId, playerId, status, remarks)
        }
    }

    suspend fun resolveConflictKeepServer(sessionId: String, playerId: String) {
        databaseProvider.currentOrNull()?.localAttendanceDao()?.delete(sessionId, playerId)
    }

    suspend fun sessionSquadId(sessionId: String): String? =
        databaseProvider.currentOrNull()?.sessionCacheDao()?.get(sessionId)?.squadId

    suspend fun session(sessionId: String): TrainingSessionSyncDto? {
        val row = databaseProvider.currentOrNull()?.sessionCacheDao()?.get(sessionId) ?: return null
        return decodeSession(row.json)
    }

    suspend fun conflictDetail(row: LocalAttendanceEntity): AttendanceConflict {
        val playerJson = databaseProvider.currentOrNull()?.playerCacheDao()?.all()
            ?.firstOrNull { it.id == row.playerId }?.json
        val player = playerJson?.let { runCatching { json.decodeFromString<PlayerSyncDto>(it) }.getOrNull() }
        val conflict = row.conflictJson?.let { runCatching { json.parseToJsonElement(it).jsonObject }.getOrNull() }
        val server = conflict?.get("serverRecord")?.let { runCatching { it.jsonObject }.getOrNull() }
        return AttendanceConflict(
            sessionId = row.sessionId,
            playerId = row.playerId,
            playerName = listOfNotNull(player?.firstName, player?.lastName).joinToString(" ").ifBlank { row.playerId },
            localStatus = row.status,
            localRemarks = row.remarks,
            serverStatus = server?.get("status")?.toString()?.trim('"'),
            serverRemarks = server?.get("remarks")?.toString()?.trim('"')?.takeIf { it != "null" },
            reason = conflict?.get("reason")?.toString()?.trim('"') ?: "Another coach recorded this player.",
            clientTransactionId = row.clientTransactionId,
        )
    }
}
