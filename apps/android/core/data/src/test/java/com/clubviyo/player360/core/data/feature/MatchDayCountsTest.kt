package com.clubviyo.player360.core.data.feature

import com.clubviyo.player360.core.data.api.MatchEventDto
import com.clubviyo.player360.core.data.api.ParameterDto
import com.clubviyo.player360.core.data.api.TemplateDefinitionDto
import com.clubviyo.player360.core.data.api.TemplateDto
import com.clubviyo.player360.core.data.api.TemplateParameterRefDto
import com.clubviyo.player360.core.data.db.LocalMatchEventEntity
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class MatchDayCountsTest {
    @Test
    fun pendingLocalEventsAddToTheServerCountAndStayUnconfirmed() {
        val server = listOf(event("srv-1", "p1", "try"))
        val local = listOf(localEvent("tx-1", "p1", "try", pending = true))
        val count = MatchDayCounts.count(server, local, "p1", "try")
        assertEquals(1, count.serverValue)
        assertEquals(2, count.displayed)
        assertTrue(count.unconfirmed)
        assertFalse(count.displayed == count.serverValue)
    }

    @Test
    fun undoIsAReversalThatDropsTheCountBeforeAndAfterSync() {
        val pending = localEvent("tx-1", "p1", "runs", pending = true)
        val undoPending = localReversal("tx-2", pending)
        val beforeSync = MatchDayCounts.count(emptyList(), listOf(pending, undoPending), "p1", "runs")
        assertEquals(0, beforeSync.displayed)
        assertTrue(beforeSync.unconfirmed)

        val server = listOf(event("srv-9", "p1", "wicket"))
        val settled = localEvent("tx-9", "p1", "wicket", pending = false, serverId = "srv-9")
        val undoAfter = localReversal("tx-10", settled, reversesServerId = "srv-9")
        val afterSync = MatchDayCounts.count(server, listOf(settled, undoAfter), "p1", "wicket")
        assertEquals(1, afterSync.serverValue)
        assertEquals(0, afterSync.displayed)
        assertTrue(afterSync.unconfirmed)
    }

    @Test
    fun cricketTemplateTilesAreBuiltFromDefinitionWithoutSportBranches() {
        val template = TemplateDto(
            id = "tmpl-cricket",
            code = "cricket_match",
            name = "Cricket match",
            kind = "match",
            versionId = "tv-1",
            version = 1,
            sportId = "sport-cricket",
            definition = TemplateDefinitionDto(
                parameters = listOf(
                    TemplateParameterRefDto("p-runs", "pv-runs", sortOrder = 1),
                    TemplateParameterRefDto("p-wicket", "pv-wicket", sortOrder = 2),
                ),
            ),
        )
        val parameters = listOf(
            ParameterDto("p-runs", "runs", "Runs", "pv-runs", 1, "integer"),
            ParameterDto("p-wicket", "wicket", "Wicket", "pv-wicket", 1, "integer"),
        ).associateBy { it.id }
        val tiles = template.definition.parameters.sortedBy { it.sortOrder }.map { slot ->
            val parameter = parameters.getValue(slot.parameterId)
            MatchDayTile(slot.parameterId, slot.parameterVersionId, parameter.code, parameter.name, slot.sortOrder)
        }
        assertEquals(listOf("Runs", "Wicket"), tiles.map { it.name })
        assertFalse(tiles.any { it.code == "try" })
    }

    private fun event(id: String, playerId: String, code: String) = MatchEventDto(
        id = id,
        fixtureId = "fx-1",
        playerId = playerId,
        eventCode = code,
        eventKind = "event",
    )

    private fun localEvent(
        id: String,
        playerId: String,
        code: String,
        pending: Boolean,
        serverId: String? = null,
    ) = LocalMatchEventEntity(
        clientTransactionId = id,
        fixtureId = "fx-1",
        squadId = "squad-1",
        playerId = playerId,
        parameterVersionId = "pv",
        eventCode = code,
        eventKind = "event",
        reversesClientTransactionId = null,
        reversesServerId = null,
        serverId = serverId,
        pending = pending,
        recordedBy = "user-1",
        occurredAt = "2026-12-30T08:00:00.000Z",
        createdAtEpochMs = 1,
    )

    private fun localReversal(
        id: String,
        original: LocalMatchEventEntity,
        reversesServerId: String? = original.serverId,
    ) = original.copy(
        clientTransactionId = id,
        eventKind = "reversal",
        reversesClientTransactionId = original.clientTransactionId,
        reversesServerId = reversesServerId,
        serverId = null,
        pending = true,
        createdAtEpochMs = original.createdAtEpochMs + 1,
    )
}
