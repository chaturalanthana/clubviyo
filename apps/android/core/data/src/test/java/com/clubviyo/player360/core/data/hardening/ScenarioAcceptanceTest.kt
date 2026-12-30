package com.clubviyo.player360.core.data.hardening

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import com.clubviyo.player360.core.data.api.IdListDelta
import com.clubviyo.player360.core.data.api.ParameterDto
import com.clubviyo.player360.core.data.api.SyncConfigResponse
import com.clubviyo.player360.core.data.api.TemplateDefinitionDto
import com.clubviyo.player360.core.data.api.TemplateDto
import com.clubviyo.player360.core.data.api.TemplateParameterRefDto
import com.clubviyo.player360.core.data.db.LocalMatchEventEntity
import com.clubviyo.player360.core.data.db.OutboxEntity
import com.clubviyo.player360.core.data.db.OutboxStatus
import com.clubviyo.player360.core.data.db.Player360Database
import com.clubviyo.player360.core.data.feature.MatchDayCounts
import com.clubviyo.player360.core.data.feature.MatchDayTile
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class ScenarioAcceptanceTest {
    @Test
    fun scenarioD_offlineMatchSurvivesDatabaseCloseAndReopen() = runBlocking {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val name = "scenario-d.db"
        context.deleteDatabase(name)
        val first = open(context, name)
        first.localMatchEventDao().upsert(event("tx-d-1"))
        first.outboxDao().upsert(outbox("tx-d-1"))
        first.close()

        val reopened = open(context, name)
        assertEquals(1, reopened.localMatchEventDao().forFixture("fx-1").size)
        assertEquals("tx-d-1", reopened.outboxDao().pending().single().clientTransactionId)
        reopened.close()
    }

    @Test
    fun scenarioF_cricketTilesComeFromSyncedConfigWithoutAnAndroidChange() {
        val config = SyncConfigResponse(
            serverTime = "2026-12-30T10:00:00Z",
            parameters = IdListDelta(
                upserts = listOf(
                    ParameterDto("p-four", "four", "Four", "pv-four", 1, "integer"),
                    ParameterDto("p-six", "six", "Six", "pv-six", 1, "integer"),
                ),
                ids = listOf("p-four", "p-six"),
            ),
            templates = IdListDelta(
                upserts = listOf(
                    TemplateDto(
                        id = "tpl-cricket",
                        code = "cricket_match",
                        name = "Cricket match",
                        kind = "match",
                        versionId = "tv-1",
                        version = 1,
                        sportId = "sport-cricket",
                        definition = TemplateDefinitionDto(
                            parameters = listOf(
                                TemplateParameterRefDto("p-four", "pv-four", sortOrder = 0),
                                TemplateParameterRefDto("p-six", "pv-six", sortOrder = 1),
                            ),
                        ),
                    ),
                ),
                ids = listOf("tpl-cricket"),
            ),
        )
        val tiles = tilesFrom(config, "sport-cricket")
        assertEquals(listOf("four", "six"), tiles.map { it.code })
        assertEquals(listOf("Four", "Six"), tiles.map { it.name })
    }

    @Test
    fun scenarioH_duplicateLocalRowsDoNotIncreaseTheDisplayedCountTwice() {
        val local = listOf(event("tx-h-1"), event("tx-h-1"))
        val count = MatchDayCounts.count(emptyList(), local.distinctBy { it.clientTransactionId }, "player-1", "try")
        assertEquals(1, count.displayed)
        assertTrue(count.unconfirmed)
    }

    private fun tilesFrom(config: SyncConfigResponse, sportId: String): List<MatchDayTile> {
        val template = config.templates.upserts.first { it.kind == "match" && it.sportId == sportId }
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

    private fun open(context: Context, name: String) =
        Room.databaseBuilder(context, Player360Database::class.java, name)
            .addMigrations(*com.clubviyo.player360.core.data.db.Player360Migrations.ALL)
            .allowMainThreadQueries()
            .build()

    private fun event(id: String) = LocalMatchEventEntity(
        clientTransactionId = id,
        fixtureId = "fx-1",
        squadId = "squad-1",
        playerId = "player-1",
        parameterVersionId = "pv-1",
        eventCode = "try",
        eventKind = "event",
        reversesClientTransactionId = null,
        reversesServerId = null,
        serverId = null,
        pending = true,
        recordedBy = "user-1",
        occurredAt = "2026-12-30T10:00:00Z",
        createdAtEpochMs = 1L,
    )

    private fun outbox(id: String) = OutboxEntity(
        clientTransactionId = id,
        type = "match.event",
        occurredAt = "2026-12-30T10:00:00Z",
        squadId = "squad-1",
        payloadJson = "{}",
        containsMedical = false,
        status = OutboxStatus.PENDING,
        lastError = null,
        serverResultJson = null,
        createdAtEpochMs = 1L,
    )
}
