package com.clubviyo.player360.core.data.feature

import com.clubviyo.player360.core.data.api.SyncConfigResponse
import com.clubviyo.player360.core.data.api.TemplateDto

object MatchTemplates {
    /** A squad with a sport never falls back to another sport's template. */
    fun select(config: SyncConfigResponse, sportId: String?): TemplateDto? {
        val matches = config.templates.upserts.filter { it.kind == "match" && it.status == "active" }
        if (sportId == null) return matches.firstOrNull()
        return matches.firstOrNull { it.sportId == sportId } ?: matches.firstOrNull { it.sportId == null }
    }

    fun missingReason(config: SyncConfigResponse, sportId: String?): String? {
        if (sportId == null || select(config, sportId) != null) return null
        val sport = config.sports.upserts.firstOrNull { it.id == sportId }?.name ?: "this squad's sport"
        return "No active match template for $sport. Ask a club admin to add one, then refresh."
    }
}
