package com.clubviyo.player360.core.data.auth

object Permissions {
    fun has(granted: Collection<String>, key: String): Boolean {
        val set = granted.toSet()
        if (set.contains(key) || set.contains("*.*") || set.contains("*")) return true
        val parts = key.split('.')
        val scope = parts.getOrNull(0)
        val action = parts.getOrNull(1)
        if (scope != null && set.contains("$scope.*")) return true
        if (action != null && set.contains("*.$action")) return true
        return false
    }
}
