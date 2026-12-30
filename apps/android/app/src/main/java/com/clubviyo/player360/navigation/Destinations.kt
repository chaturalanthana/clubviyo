package com.clubviyo.player360.navigation

import com.clubviyo.player360.core.data.auth.Permissions

data class AppDestination(
    val route: String,
    val label: String,
    val permission: String?,
)

object Destinations {
    const val LOGIN = "login"
    const val CHANGE_PASSWORD = "change-password"
    const val HOME = "home"
    const val DASHBOARD = "dashboard"
    const val ATTENDANCE = "attendance"
    const val ATTENDANCE_SESSION = "attendance/{sessionId}"
    const val ATTENDANCE_CONFLICT = "attendance-conflict"
    const val REGISTRY = "registry"
    const val ASSESSMENTS = "assessments"
    const val MATCH_DAY = "match-day"
    const val MATCH_DAY_FIXTURE = "match-day/{fixtureId}"
    const val PROFILE = "profile"
    const val PLAYER_PROFILE = "profile/{playerId}"

    val featureDestinations = listOf(
        AppDestination(DASHBOARD, "Dashboard", "performance.view"),
        AppDestination(ATTENDANCE, "Attendance", "training.view"),
        AppDestination(REGISTRY, "Players", "players.view"),
        AppDestination(ASSESSMENTS, "Assess", "players.view"),
        AppDestination(MATCH_DAY, "Match", "fixtures.view"),
        AppDestination(PROFILE, "Profile", "players.view"),
    )

    fun visibleFeatures(permissions: Collection<String>): List<AppDestination> =
        featureDestinations.filter { destination ->
            when (destination.route) {
                DASHBOARD -> Permissions.has(permissions, "performance.view") ||
                    Permissions.has(permissions, "dashboard.view")
                else -> destination.permission == null || Permissions.has(permissions, destination.permission)
            }
        }

    fun attendanceSession(sessionId: String) = "attendance/$sessionId"

    fun matchDayFixture(fixtureId: String) = "match-day/$fixtureId"

    fun playerProfile(playerId: String) = "profile/$playerId"
}
