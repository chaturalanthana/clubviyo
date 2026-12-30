package com.clubviyo.player360.core.data.sync

import com.clubviyo.player360.core.data.api.IdListDelta
import com.clubviyo.player360.core.data.api.SportDto
import org.junit.Assert.assertEquals
import org.junit.Test

class SyncMergeTest {
    @Test
    fun incrementalConfigDropsIdsMissingFromTheLatestList() {
        val previous = IdListDelta(
            upserts = listOf(
                SportDto("a", "rugby", "Rugby"),
                SportDto("b", "cricket", "Cricket"),
            ),
            ids = listOf("a", "b"),
        )
        val incoming = IdListDelta(
            upserts = listOf(SportDto("a", "rugby", "Rugby Union")),
            ids = listOf("a"),
        )
        val kept = previous.upserts.filter { it.id in incoming.ids.toSet() }.associateBy { it.id }.toMutableMap()
        incoming.upserts.forEach { kept[it.id] = it }
        assertEquals(listOf("a"), kept.keys.toList())
        assertEquals("Rugby Union", kept.getValue("a").name)
    }
}
