package com.clubviyo.player360.core.data.feature

import androidx.room.withTransaction
import com.clubviyo.player360.core.data.api.FixtureListItemDto
import com.clubviyo.player360.core.data.api.FixtureSyncDto
import com.clubviyo.player360.core.data.api.MatchEventDto
import com.clubviyo.player360.core.data.api.MatchEventPayload
import com.clubviyo.player360.core.data.api.MatchEventReversalPayload
import com.clubviyo.player360.core.data.api.MatchRecorderDto
import com.clubviyo.player360.core.data.api.MatchSquadSyncDto
import com.clubviyo.player360.core.data.api.ParameterDto
import com.clubviyo.player360.core.data.api.Player360Api
import com.clubviyo.player360.core.data.api.PlayerSyncDto
import com.clubviyo.player360.core.data.api.SyncConfigResponse
import com.clubviyo.player360.core.data.api.TemplateDto
import com.clubviyo.player360.core.data.auth.SessionStore
import com.clubviyo.player360.core.data.db.CachedMatchEventEntity
import com.clubviyo.player360.core.data.db.CachedMatchRecordersEntity
import com.clubviyo.player360.core.data.db.DatabaseProvider
import com.clubviyo.player360.core.data.db.LocalMatchEventEntity
import com.clubviyo.player360.core.data.db.LocalSave
import com.clubviyo.player360.core.data.db.OutboxEntity
import com.clubviyo.player360.core.data.db.OutboxStatus
import com.clubviyo.player360.core.data.sync.SyncEngine
import com.clubviyo.player360.core.data.sync.SyncScheduler
import java.time.Instant
import java.util.UUID
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.flowOf
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject

data class MatchDayFixture(
    val id: String,
    val squadId: String?,
    val squadName: String,
    val homeAway: String,
    val kickoffAt: String,
    val status: String,
)

data class MatchDayPlayer(
    val player: PlayerSyncDto,
    val jerseyNumber: String,
)

data class MatchDayTile(
    val parameterId: String,
    val parameterVersionId: String,
    val code: String,
    val name: String,
    val sortOrder: Int,
)

data class MatchDayBoard(
    val fixture: MatchDayFixture?,
    val players: List<MatchDayPlayer>,
    val tiles: List<MatchDayTile>,
    val templateName: String?,
    val serverEvents: List<MatchEventDto>,
    val localEvents: List<LocalMatchEventEntity>,
    val recorderIds: List<String>,
    val canRecord: Boolean,
    val blockedReason: String?,
    val timezone: String?,
    val lastUndo: LocalMatchEventEntity?,
)

@Singleton
class MatchDayRepository @Inject constructor(
    private val api: Player360Api,
    private val databaseProvider: DatabaseProvider,
    private val json: Json,
    private val featureAccess: FeatureAccess,
    private val sessionStore: SessionStore,
    private val syncEngine: SyncEngine,
    private val syncScheduler: SyncScheduler,
) {
    suspend fun sync() {
        syncEngine.syncOnce()
    }

    suspend fun fixtures(): List<MatchDayFixture> {
        val gate = featureAccess.current()
        if (!gate.canReadCache()) return emptyList()
        val squadNames = gate.context?.squads.orEmpty().associate { it.id to it.name }
        val cached = cachedFixtures(gate.squadIds, squadNames)
        if (cached.isNotEmpty()) return cached
        val response = runCatching { api.fixtures() }.getOrNull()
        val items = response?.body()?.items.orEmpty()
        return items.map { it.toFixture(squadNames) }.sortedByDescending { it.kickoffAt }
    }

    suspend fun refresh(fixtureId: String) {
        syncEngine.syncOnce()
        val db = databaseProvider.currentOrNull() ?: return
        runCatching { api.matchEvents(fixtureId) }.getOrNull()?.takeIf { it.isSuccessful }?.body()?.let { body ->
            db.matchEventCacheDao().clearFixture(fixtureId)
            db.matchEventCacheDao().upsertAll(
                body.items.map { event ->
                    CachedMatchEventEntity(event.id, fixtureId, json.encodeToString(MatchEventDto.serializer(), event))
                },
            )
        }
        runCatching { api.matchRecorders(fixtureId) }.getOrNull()?.takeIf { it.isSuccessful }?.body()?.let { body ->
            db.matchRecorderCacheDao().put(
                CachedMatchRecordersEntity(
                    fixtureId,
                    json.encodeToString(ListSerializer(MatchRecorderDto.serializer()), body.items),
                ),
            )
        }
        runCatching { api.matchSquad(fixtureId) }.getOrNull()?.takeIf { it.isSuccessful }?.body()?.let { body ->
            val fixture = fixtures().firstOrNull { it.id == fixtureId }
            val squadId = fixture?.squadId ?: return@let
            db.configCacheDao().put(
                com.clubviyo.player360.core.data.db.CachedConfigEntity(
                    collection = "squad:$squadId:matchSquadLive:$fixtureId",
                    json = json.encodeToString(ListSerializer(MatchSquadSyncDto.serializer()), body.items),
                    idsJson = json.encodeToString(body.items.map { it.id }),
                ),
            )
        }
    }

    fun observeChanges(fixtureId: String): Flow<Unit> {
        val db = databaseProvider.currentOrNull() ?: return flowOf(Unit)
        return combine(
            db.matchEventCacheDao().observeFixture(fixtureId),
            db.localMatchEventDao().observeFixture(fixtureId),
            db.matchRecorderCacheDao().observe(fixtureId),
            db.playerCacheDao().observeAll(),
            db.contextDao().observe(),
        ) { _, _, _, _, _ -> }
    }

    suspend fun board(fixtureId: String): MatchDayBoard {
        val gate = featureAccess.current()
        val db = databaseProvider.currentOrNull() ?: return emptyBoard()
        val fixture = fixtures().firstOrNull { it.id == fixtureId }
        val squadId = fixture?.squadId
        val players = matchPlayers(fixtureId, squadId)
        val tiles = matchTiles(squadId)
        val server = db.matchEventCacheDao().forFixture(fixtureId).mapNotNull {
            runCatching { json.decodeFromString<MatchEventDto>(it.json) }.getOrNull()
        }
        val local = db.localMatchEventDao().forFixture(fixtureId)
        val recorderIds = recorderIds(fixtureId)
        val userId = sessionStore.snapshot().user?.id
        val canCreate = gate.can("performance.create")
        val assignedOnly = recorderIds.isNotEmpty()
        val isRecorder = userId != null && userId in recorderIds
        val missingTemplate = cachedConfig()?.let { MatchTemplates.missingReason(it, squadSportId(squadId)) }
        val canRecord = canCreate && (!assignedOnly || isRecorder) && gate.canReadCache() && missingTemplate == null
        val blocked = when {
            !gate.can("fixtures.view") -> "You do not have permission to view fixtures."
            !gate.canReadCache() -> "Cached match data expired. Connect to refresh. Unsent recordings are kept."
            !canCreate -> "You do not have permission to record match events."
            assignedOnly && !isRecorder -> "Only assigned recorders can record this match."
            else -> missingTemplate
        }
        val cacheOpen = gate.canReadCache()
        return MatchDayBoard(
            fixture = if (cacheOpen) fixture else null,
            players = if (cacheOpen) players else emptyList(),
            tiles = if (cacheOpen) tiles else emptyList(),
            templateName = if (cacheOpen) matchTemplate(squadId)?.name else null,
            serverEvents = if (cacheOpen) server else emptyList(),
            localEvents = local,
            recorderIds = recorderIds,
            canRecord = canRecord,
            blockedReason = blocked,
            timezone = gate.context?.club?.timezone,
            lastUndo = MatchDayCounts.lastUndoable(local, userId),
        )
    }

    suspend fun record(fixtureId: String, playerId: String, tile: MatchDayTile): String {
        val board = board(fixtureId)
        if (!board.canRecord) error(board.blockedReason ?: "You cannot record this match.")
        val db = databaseProvider.currentOrNull()
            ?: error("Open a user/club database before recording work.")
        val clientTransactionId = UUID.randomUUID().toString()
        val occurredAt = Instant.now().toString()
        val payload = json.encodeToJsonElement(
            MatchEventPayload(
                fixtureId = fixtureId,
                playerId = playerId,
                parameterVersionId = tile.parameterVersionId,
                eventCode = tile.code,
                recordedAt = occurredAt,
            ),
        ).jsonObject
        LocalSave.run {
            db.withTransaction {
                db.localMatchEventDao().upsert(
                    LocalMatchEventEntity(
                        clientTransactionId = clientTransactionId,
                        fixtureId = fixtureId,
                        squadId = board.fixture?.squadId,
                        playerId = playerId,
                        parameterVersionId = tile.parameterVersionId,
                        eventCode = tile.code,
                        eventKind = "event",
                        reversesClientTransactionId = null,
                        reversesServerId = null,
                        serverId = null,
                        pending = true,
                        recordedBy = sessionStore.snapshot().user?.id,
                        occurredAt = occurredAt,
                        createdAtEpochMs = System.currentTimeMillis(),
                    ),
                )
                db.outboxDao().upsert(outbox(clientTransactionId, "match.event", occurredAt, board.fixture?.squadId, payload))
            }
        }
        syncScheduler.enqueueNow()
        return clientTransactionId
    }

    suspend fun undo(fixtureId: String): String? {
        val board = board(fixtureId)
        val original = board.lastUndo ?: return null
        if (!board.canRecord && original.recordedBy != sessionStore.snapshot().user?.id) {
            error(board.blockedReason ?: "You cannot reverse this event.")
        }
        val gate = featureAccess.current()
        val own = original.recordedBy == sessionStore.snapshot().user?.id
        if (!gate.can("performance.edit") && !(gate.can("performance.create") && own)) {
            error("You can reverse only events you recorded, unless you have performance.edit.")
        }
        val db = databaseProvider.currentOrNull()
            ?: error("Open a user/club database before recording work.")
        val clientTransactionId = UUID.randomUUID().toString()
        val occurredAt = Instant.now().toString()
        val payload = json.encodeToJsonElement(
            MatchEventReversalPayload(
                reversesClientTransactionId = original.clientTransactionId,
                reversesServerId = original.serverId,
                recordedAt = occurredAt,
            ),
        ).jsonObject
        db.withTransaction {
            db.localMatchEventDao().upsert(
                LocalMatchEventEntity(
                    clientTransactionId = clientTransactionId,
                    fixtureId = fixtureId,
                    squadId = original.squadId,
                    playerId = original.playerId,
                    parameterVersionId = original.parameterVersionId,
                    eventCode = original.eventCode,
                    eventKind = "reversal",
                    reversesClientTransactionId = original.clientTransactionId,
                    reversesServerId = original.serverId,
                    serverId = null,
                    pending = true,
                    recordedBy = sessionStore.snapshot().user?.id,
                    occurredAt = occurredAt,
                    createdAtEpochMs = System.currentTimeMillis(),
                ),
            )
            db.outboxDao().upsert(
                outbox(clientTransactionId, "match.event.reversal", occurredAt, original.squadId, payload),
            )
        }
        syncScheduler.enqueueNow()
        return clientTransactionId
    }

    private fun outbox(
        id: String,
        type: String,
        occurredAt: String,
        squadId: String?,
        payload: JsonObject,
    ) = OutboxEntity(
        clientTransactionId = id,
        type = type,
        occurredAt = occurredAt,
        squadId = squadId,
        payloadJson = json.encodeToString(JsonObject.serializer(), payload),
        containsMedical = false,
        status = OutboxStatus.PENDING,
        lastError = null,
        serverResultJson = null,
        createdAtEpochMs = System.currentTimeMillis(),
    )

    private suspend fun cachedFixtures(
        squadIds: List<String>,
        squadNames: Map<String, String>,
    ): List<MatchDayFixture> {
        val db = databaseProvider.currentOrNull() ?: return emptyList()
        return squadIds.flatMap { squadId ->
            val row = db.configCacheDao().get("squad:$squadId:fixtures") ?: return@flatMap emptyList()
            runCatching {
                json.parseToJsonElement(row.json).jsonArray.mapNotNull { element ->
                    runCatching { json.decodeFromJsonElement<FixtureSyncDto>(element) }.getOrNull()
                }
            }.getOrDefault(emptyList()).map { fixture ->
                MatchDayFixture(
                    id = fixture.id,
                    squadId = fixture.squadId ?: squadId,
                    squadName = squadNames[fixture.squadId ?: squadId].orEmpty(),
                    homeAway = fixture.homeAway,
                    kickoffAt = fixture.kickoffAt,
                    status = fixture.status,
                )
            }
        }.sortedByDescending { it.kickoffAt }
    }

    private suspend fun matchPlayers(fixtureId: String, squadId: String?): List<MatchDayPlayer> {
        val db = databaseProvider.currentOrNull() ?: return emptyList()
        val squadPlayers = if (squadId != null) db.playerCacheDao().forSquad(squadId) else db.playerCacheDao().all()
        val decoded = squadPlayers.mapNotNull { runCatching { json.decodeFromString<PlayerSyncDto>(it.json) }.getOrNull() }
        val liveKey = squadId?.let { "squad:$it:matchSquadLive:$fixtureId" }
        val live = liveKey?.let { db.configCacheDao().get(it) }?.json?.let { blob ->
            runCatching {
                json.decodeFromString(ListSerializer(MatchSquadSyncDto.serializer()), blob)
            }.getOrNull()
        }
        val cached = squadId?.let { db.configCacheDao().get("squad:$it:matchSquad") }?.json?.let { blob ->
            runCatching {
                json.parseToJsonElement(blob).jsonArray.mapNotNull { element ->
                    runCatching { json.decodeFromJsonElement<MatchSquadSyncDto>(element) }.getOrNull()
                }
            }.getOrDefault(emptyList())
        }.orEmpty()
        val squad = (live ?: cached).filter { it.fixtureId == fixtureId }
        if (squad.isEmpty()) return emptyList()
        val byId = decoded.associateBy { it.id }
        return squad.mapNotNull { row ->
            val player = byId[row.playerId] ?: return@mapNotNull null
            MatchDayPlayer(player, row.jerseyNumber ?: player.jerseyNumber ?: "–")
        }.sortedBy { it.jerseyNumber.toIntOrNull() ?: Int.MAX_VALUE }
    }

    private suspend fun matchTiles(squadId: String?): List<MatchDayTile> {
        val config = cachedConfig() ?: return emptyList()
        val template = matchTemplate(squadId) ?: return emptyList()
        val parameters = config.parameters.upserts.associateBy { it.id }
        return template.definition.parameters.sortedBy { it.sortOrder }.mapNotNull { slot ->
            val parameter = parameters[slot.parameterId] ?: return@mapNotNull null
            MatchDayTile(
                parameterId = slot.parameterId,
                parameterVersionId = slot.parameterVersionId.ifBlank { parameter.versionId },
                code = parameter.code,
                name = parameter.name,
                sortOrder = slot.sortOrder,
            )
        }
    }

    private suspend fun matchTemplate(squadId: String?): TemplateDto? {
        val config = cachedConfig() ?: return null
        return MatchTemplates.select(config, squadSportId(squadId))
    }

    private suspend fun squadSportId(squadId: String?): String? =
        featureAccess.current().context?.squads?.firstOrNull { it.id == squadId }?.sportId

    private suspend fun cachedConfig(): SyncConfigResponse? {
        val row = databaseProvider.currentOrNull()?.configCacheDao()?.get("config") ?: return null
        return runCatching { json.decodeFromString<SyncConfigResponse>(row.json) }.getOrNull()
    }

    private suspend fun recorderIds(fixtureId: String): List<String> {
        val row = databaseProvider.currentOrNull()?.matchRecorderCacheDao()?.get(fixtureId) ?: return emptyList()
        return runCatching {
            json.decodeFromString(ListSerializer(MatchRecorderDto.serializer()), row.json)
        }.getOrDefault(emptyList()).map { it.userId }
    }

    private fun FixtureListItemDto.toFixture(squadNames: Map<String, String>) = MatchDayFixture(
        id = id,
        squadId = squadId,
        squadName = squadNames[squadId].orEmpty(),
        homeAway = homeAway,
        kickoffAt = kickoffAt,
        status = status,
    )

    fun emptyBoard() = MatchDayBoard(
        fixture = null,
        players = emptyList(),
        tiles = emptyList(),
        templateName = null,
        serverEvents = emptyList(),
        localEvents = emptyList(),
        recorderIds = emptyList(),
        canRecord = false,
        blockedReason = null,
        timezone = null,
        lastUndo = null,
    )
}

@Suppress("unused")
private val parameterKeep: ParameterDto? = null
