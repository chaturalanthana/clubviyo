package com.clubviyo.player360.core.data.feature

import com.clubviyo.player360.core.data.api.MatchEventDto
import com.clubviyo.player360.core.data.db.LocalMatchEventEntity

data class MatchDayCount(
    val displayed: Int,
    val serverValue: Int,
    val unconfirmed: Boolean,
)

data class MatchDayActiveEvent(
    val playerId: String,
    val eventCode: String,
    val clientTransactionId: String?,
    val serverId: String?,
    val pending: Boolean,
    val recordedBy: String?,
)

object MatchDayCounts {
    fun activeEvents(
        server: List<MatchEventDto>,
        local: List<LocalMatchEventEntity>,
    ): List<MatchDayActiveEvent> {
        val reversedServerIds = (
            server.filter { it.eventKind == "reversal" }.mapNotNull { it.reversesEventId } +
                local.filter { it.eventKind == "reversal" }.mapNotNull { it.reversesServerId }
            ).toSet()
        val reversedClientIds = local
            .filter { it.eventKind == "reversal" }
            .mapNotNull { it.reversesClientTransactionId }
            .toSet()
        val serverIds = server.map { it.id }.toSet()
        val active = mutableListOf<MatchDayActiveEvent>()
        server.filter { it.eventKind == "event" && it.id !in reversedServerIds }.forEach { row ->
            active += MatchDayActiveEvent(
                playerId = row.playerId,
                eventCode = row.eventCode.orEmpty(),
                clientTransactionId = local.firstOrNull { it.serverId == row.id }?.clientTransactionId,
                serverId = row.id,
                pending = false,
                recordedBy = row.recordedBy,
            )
        }
        local.filter { it.eventKind == "event" }.forEach { row ->
            if (row.clientTransactionId in reversedClientIds) return@forEach
            if (row.serverId != null && row.serverId in reversedServerIds) return@forEach
            if (row.serverId != null && row.serverId in serverIds) return@forEach
            active += MatchDayActiveEvent(
                playerId = row.playerId,
                eventCode = row.eventCode,
                clientTransactionId = row.clientTransactionId,
                serverId = row.serverId,
                pending = row.pending || row.serverId == null,
                recordedBy = row.recordedBy,
            )
        }
        return active
    }

    fun count(
        server: List<MatchEventDto>,
        local: List<LocalMatchEventEntity>,
        playerId: String,
        eventCode: String,
    ): MatchDayCount {
        val reversedOnServer = server
            .filter { it.eventKind == "reversal" }
            .mapNotNull { it.reversesEventId }
            .toSet()
        val serverValue = server.count {
            it.eventKind == "event" &&
                it.playerId == playerId &&
                it.eventCode == eventCode &&
                it.id !in reversedOnServer
        }
        val displayed = activeEvents(server, local).count { it.playerId == playerId && it.eventCode == eventCode }
        val pendingLocal = local.any { it.pending && it.playerId == playerId && it.eventCode == eventCode }
        return MatchDayCount(
            displayed = displayed,
            serverValue = serverValue,
            unconfirmed = pendingLocal || displayed != serverValue,
        )
    }

    fun lastUndoable(
        local: List<LocalMatchEventEntity>,
        recordedBy: String?,
    ): LocalMatchEventEntity? {
        val reversedClients = local.filter { it.eventKind == "reversal" }.mapNotNull { it.reversesClientTransactionId }.toSet()
        val reversedServers = local.filter { it.eventKind == "reversal" }.mapNotNull { it.reversesServerId }.toSet()
        return local.lastOrNull { row ->
            row.eventKind == "event" &&
                (recordedBy == null || row.recordedBy == recordedBy) &&
                row.clientTransactionId !in reversedClients &&
                (row.serverId == null || row.serverId !in reversedServers)
        }
    }
}
