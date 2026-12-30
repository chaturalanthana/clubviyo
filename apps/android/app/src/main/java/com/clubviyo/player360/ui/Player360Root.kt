package com.clubviyo.player360.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Assessment
import androidx.compose.material.icons.outlined.Dashboard
import androidx.compose.material.icons.outlined.Event
import androidx.compose.material.icons.outlined.Groups
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.SportsRugby
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import com.clubviyo.player360.core.data.sync.SyncProblem
import com.clubviyo.player360.core.designsystem.component.ClubViYoLogo
import com.clubviyo.player360.core.designsystem.component.ClubViYoLogoStyle
import com.clubviyo.player360.core.designsystem.component.PlaceholderScreen
import com.clubviyo.player360.core.designsystem.component.Player360PrimaryButton
import com.clubviyo.player360.core.designsystem.component.Player360TextField
import com.clubviyo.player360.core.designsystem.theme.Navy900
import com.clubviyo.player360.navigation.Destinations

@Composable
fun Player360Root(viewModel: SessionViewModel = hiltViewModel()) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val syncProblem by viewModel.syncProblem.collectAsStateWithLifecycle()
    val auth = state.auth

    when {
        state.loading && auth == null -> LoadingScreen()
        auth?.signedIn != true -> LoginScreen(
            loading = state.loading,
            error = state.error,
            onLogin = viewModel::login,
        )
        auth.mustChangePassword -> ChangePasswordScreen(
            email = auth.user?.email.orEmpty(),
            loading = state.loading,
            error = state.error,
            onSubmit = { viewModel.changePassword(null, it) },
            onLogout = viewModel::requestLogout,
        )
        else -> HomeShell(
            displayName = auth.user?.displayName.orEmpty(),
            clubName = auth.memberships.firstOrNull { it.tenantId == auth.tenantId }?.tenantName
                ?: auth.memberships.firstOrNull()?.tenantName.orEmpty(),
            permissions = auth.context?.membership?.permissions
                ?: auth.memberships.firstOrNull { it.tenantId == auth.tenantId }?.permissions
                ?: auth.memberships.firstOrNull()?.permissions
                ?: emptyList(),
            syncProblem = syncProblem,
            onSignInAgain = viewModel::confirmLogout,
            onLogout = viewModel::requestLogout,
        )
    }

    val unsent = state.logoutWarningUnsent
    if (unsent != null) {
        AlertDialog(
            onDismissRequest = viewModel::dismissLogoutWarning,
            title = { Text("Unsent recordings") },
            text = {
                Text(
                    "You have $unsent unsent recording(s). They stay encrypted on this phone for your next login. Sign out anyway?",
                )
            },
            confirmButton = {
                TextButton(onClick = viewModel::confirmLogout) { Text("Sign out") }
            },
            dismissButton = {
                TextButton(onClick = viewModel::dismissLogoutWarning) { Text("Stay signed in") }
            },
        )
    }
}

@Composable
private fun LoadingScreen() {
    Box(Modifier.fillMaxSize().background(Navy900), contentAlignment = Alignment.Center) {
        CircularProgressIndicator(color = MaterialTheme.colorScheme.secondary)
    }
}

@Composable
private fun LoginScreen(
    loading: Boolean,
    error: String?,
    onLogin: (String, String) -> Unit,
) {
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Navy900)
            .verticalScroll(rememberScrollState())
            .padding(24.dp),
        verticalArrangement = Arrangement.Center,
    ) {
        ClubViYoLogo(style = ClubViYoLogoStyle.StackedOnDark, height = 120.dp)
        Spacer(Modifier.height(24.dp))
        Text("Player 360", style = MaterialTheme.typography.headlineMedium, color = MaterialTheme.colorScheme.onPrimary)
        Text(
            "Sign in with your club account.",
            style = MaterialTheme.typography.bodyLarge,
            color = MaterialTheme.colorScheme.onPrimary.copy(alpha = 0.8f),
        )
        Spacer(Modifier.height(24.dp))
        Player360TextField(email, { email = it }, "Email")
        Spacer(Modifier.height(12.dp))
        Player360TextField(password, { password = it }, "Password", password = true)
        if (!error.isNullOrBlank()) {
            Spacer(Modifier.height(12.dp))
            Text(error, color = MaterialTheme.colorScheme.error)
        }
        Spacer(Modifier.height(20.dp))
        Player360PrimaryButton(
            text = "Sign in",
            onClick = { onLogin(email, password) },
            loading = loading,
            enabled = email.isNotBlank() && password.length >= 8,
        )
    }
}

@Composable
private fun ChangePasswordScreen(
    email: String,
    loading: Boolean,
    error: String?,
    onSubmit: (String) -> Unit,
    onLogout: () -> Unit,
) {
    var password by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf("") }
    var localError by remember { mutableStateOf<String?>(null) }
    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(24.dp)
            .verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.Center,
    ) {
        ClubViYoLogo(style = ClubViYoLogoStyle.StackedColor, height = 96.dp)
        Spacer(Modifier.height(16.dp))
        Text("Set your own password", style = MaterialTheme.typography.headlineMedium)
        Text("Signed in as $email", style = MaterialTheme.typography.bodyMedium)
        Spacer(Modifier.height(16.dp))
        Player360TextField(password, { password = it }, "New password", password = true)
        Spacer(Modifier.height(12.dp))
        Player360TextField(confirm, { confirm = it }, "Confirm password", password = true)
        val shownError = localError ?: error
        if (!shownError.isNullOrBlank()) {
            Spacer(Modifier.height(12.dp))
            Text(shownError, color = MaterialTheme.colorScheme.error)
        }
        Spacer(Modifier.height(20.dp))
        Player360PrimaryButton(
            text = "Save password",
            loading = loading,
            onClick = {
                localError = when {
                    password.length < 10 -> "New password must be at least 10 characters."
                    password != confirm -> "Passwords do not match."
                    else -> null
                }
                if (localError == null) onSubmit(password)
            },
        )
        TextButton(onClick = onLogout, modifier = Modifier.fillMaxWidth()) {
            Text("Sign out")
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun HomeShell(
    displayName: String,
    clubName: String,
    permissions: List<String>,
    syncProblem: SyncProblem?,
    onSignInAgain: () -> Unit,
    onLogout: () -> Unit,
) {
    val destinations = Destinations.visibleFeatures(permissions)
    val navController = rememberNavController()
    val start = destinations.firstOrNull()?.route ?: Destinations.DASHBOARD
    val backStack by navController.currentBackStackEntryAsState()
    val current = backStack?.destination?.route ?: start

    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        topBar = {
            Column {
                TopAppBar(
                    title = {
                        Column {
                            Text("Player 360")
                            Text(
                                listOf(displayName, clubName).filter { it.isNotBlank() }.joinToString(" · "),
                                style = MaterialTheme.typography.bodyMedium,
                            )
                        }
                    },
                    actions = {
                        TextButton(onClick = onLogout) { Text("Sign out") }
                    },
                    colors = TopAppBarDefaults.topAppBarColors(
                        containerColor = Navy900,
                        titleContentColor = MaterialTheme.colorScheme.onPrimary,
                        actionIconContentColor = MaterialTheme.colorScheme.onPrimary,
                    ),
                )
                syncProblem?.let { SyncProblemBanner(it, onSignInAgain) }
            }
        },
        bottomBar = {
            if (destinations.isNotEmpty()) {
                NavigationBar(containerColor = MaterialTheme.colorScheme.surfaceContainer) {
                    destinations.forEach { destination ->
                        NavigationBarItem(
                            selected = current == destination.route ||
                                current?.startsWith("${destination.route}/") == true,
                            onClick = {
                                navController.navigate(destination.route) {
                                    popUpTo(start) { saveState = true }
                                    launchSingleTop = true
                                    restoreState = true
                                }
                            },
                            icon = { Icon(destination.icon(), contentDescription = destination.label) },
                            label = { Text(destination.label) },
                        )
                    }
                }
            }
        },
    ) { padding ->
        NavHost(
            navController = navController,
            startDestination = start,
            modifier = Modifier.padding(padding),
        ) {
            composable(Destinations.DASHBOARD) {
                com.clubviyo.player360.feature.DashboardRoute()
            }
            composable(Destinations.ATTENDANCE) {
                com.clubviyo.player360.feature.AttendanceRoute(
                    onOpenSession = { sessionId -> navController.navigate(Destinations.attendanceSession(sessionId)) },
                    onOpenConflicts = { navController.navigate(Destinations.ATTENDANCE_CONFLICT) },
                )
            }
            composable(Destinations.ATTENDANCE_SESSION) { entry ->
                val sessionId = entry.arguments?.getString("sessionId").orEmpty()
                com.clubviyo.player360.feature.AttendanceSessionRoute(
                    sessionId = sessionId,
                    onOpenConflicts = { navController.navigate(Destinations.ATTENDANCE_CONFLICT) },
                )
            }
            composable(Destinations.ATTENDANCE_CONFLICT) {
                com.clubviyo.player360.feature.AttendanceConflictRoute()
            }
            composable(Destinations.REGISTRY) {
                com.clubviyo.player360.feature.RegistryRoute(
                    onOpenPlayer = { playerId -> navController.navigate(Destinations.playerProfile(playerId)) },
                )
            }
            composable(Destinations.ASSESSMENTS) {
                com.clubviyo.player360.assessment.RapidAssessmentRoute()
            }
            composable(Destinations.MATCH_DAY) {
                com.clubviyo.player360.matchday.MatchDayListRoute(
                    onOpenFixture = { fixtureId -> navController.navigate(Destinations.matchDayFixture(fixtureId)) },
                )
            }
            composable(Destinations.MATCH_DAY_FIXTURE) { entry ->
                val fixtureId = entry.arguments?.getString("fixtureId").orEmpty()
                com.clubviyo.player360.matchday.MatchDayRecordRoute(fixtureId)
            }
            composable(Destinations.PROFILE) {
                com.clubviyo.player360.profile.ProfileListRoute(
                    onOpenPlayer = { playerId -> navController.navigate(Destinations.playerProfile(playerId)) },
                )
            }
            composable(Destinations.PLAYER_PROFILE) { entry ->
                val playerId = entry.arguments?.getString("playerId").orEmpty()
                com.clubviyo.player360.profile.PlayerProfileRoute(playerId)
            }
        }
    }
}

@Composable
internal fun SyncProblemBanner(problem: SyncProblem, onSignInAgain: () -> Unit) {
    val message = when (problem) {
        SyncProblem.SERVER_ERROR -> "The club server keeps failing. The app will keep trying."
        SyncProblem.SIGN_IN_EXPIRED -> "Your sign-in has expired. Sign in again to sync."
        SyncProblem.FAILED -> "Sync failed."
    }
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(MaterialTheme.colorScheme.errorContainer)
            .semantics { liveRegion = LiveRegionMode.Polite }
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            "$message Unsent recordings are kept on this phone.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onErrorContainer,
            modifier = Modifier.weight(1f),
        )
        if (problem == SyncProblem.SIGN_IN_EXPIRED) {
            TextButton(onClick = onSignInAgain) { Text("Sign in again") }
        }
    }
}

private fun com.clubviyo.player360.navigation.AppDestination.icon(): ImageVector = when (route) {
    Destinations.DASHBOARD -> Icons.Outlined.Dashboard
    Destinations.ATTENDANCE -> Icons.Outlined.Event
    Destinations.REGISTRY -> Icons.Outlined.Groups
    Destinations.ASSESSMENTS -> Icons.Outlined.Assessment
    Destinations.MATCH_DAY -> Icons.Outlined.SportsRugby
    else -> Icons.Outlined.Person
}
