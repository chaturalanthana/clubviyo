package com.clubviyo.player360.core.data.feature

import com.clubviyo.player360.core.data.api.IdListDelta
import com.clubviyo.player360.core.data.api.SportDto
import com.clubviyo.player360.core.data.api.SyncConfigResponse
import com.clubviyo.player360.core.data.api.TemplateDto
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class MatchTemplatesTest {
    private val rugby = template("rugby", sportId = "sport-rugby")
    private val cricket = template("cricket", sportId = "sport-cricket")
    private val general = template("general", sportId = null)

    @Test
    fun squadSportPicksItsOwnTemplateEvenWhenOthersComeFirst() {
        val config = config(rugby, general, cricket)
        assertEquals("cricket", MatchTemplates.select(config, "sport-cricket")?.id)
        assertNull(MatchTemplates.missingReason(config, "sport-cricket"))
    }

    @Test
    fun squadSportFallsBackOnlyToATemplateWithNoSport() {
        val config = config(rugby, general)
        assertEquals("general", MatchTemplates.select(config, "sport-cricket")?.id)
        assertNull(MatchTemplates.missingReason(config, "sport-cricket"))
    }

    @Test
    fun squadSportWithoutAnActiveTemplateGetsAMessageInsteadOfAnotherSport() {
        val config = config(
            rugby,
            cricket.copy(status = "inactive"),
            template("cricket-assessment", sportId = "sport-cricket", kind = "assessment"),
        )
        assertNull(MatchTemplates.select(config, "sport-cricket"))
        assertEquals(
            "No active match template for Cricket. Ask a club admin to add one, then refresh.",
            MatchTemplates.missingReason(config, "sport-cricket"),
        )
    }

    @Test
    fun squadWithoutASportKeepsTheFirstActiveTemplate() {
        val config = config(rugby, cricket, general)
        assertEquals("rugby", MatchTemplates.select(config, null)?.id)
        assertNull(MatchTemplates.missingReason(config, null))
        assertNull(MatchTemplates.missingReason(config(), null))
    }

    private fun config(vararg templates: TemplateDto) = SyncConfigResponse(
        serverTime = "2026-12-30T10:00:00Z",
        sports = IdListDelta(upserts = listOf(SportDto("sport-cricket", "cricket", "Cricket"))),
        templates = IdListDelta(upserts = templates.toList(), ids = templates.map { it.id }),
    )

    private fun template(id: String, sportId: String?, kind: String = "match") = TemplateDto(
        id = id,
        code = id,
        name = id,
        kind = kind,
        versionId = "tv-$id",
        version = 1,
        sportId = sportId,
    )
}
