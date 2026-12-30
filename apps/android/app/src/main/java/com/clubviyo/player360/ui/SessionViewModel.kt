package com.clubviyo.player360.ui

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.clubviyo.player360.core.data.api.ApiException
import com.clubviyo.player360.core.data.auth.AuthRepository
import com.clubviyo.player360.core.data.auth.AuthState
import com.clubviyo.player360.core.data.auth.SessionStore
import com.clubviyo.player360.core.data.offline.OfflineAccess
import com.clubviyo.player360.core.data.offline.OfflineAccessPolicy
import com.clubviyo.player360.core.data.offline.OfflinePolicy
import com.clubviyo.player360.core.data.sync.OutboxRepository
import com.clubviyo.player360.core.data.sync.SyncEngine
import com.clubviyo.player360.core.data.sync.SyncProblem
import dagger.hilt.android.lifecycle.HiltViewModel
import javax.inject.Inject
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class SessionUiState(
    val loading: Boolean = true,
    val auth: AuthState? = null,
    val error: String? = null,
    val logoutWarningUnsent: Int? = null,
    val offlineAccess: OfflineAccess = OfflineAccess.FULL,
)

@HiltViewModel
class SessionViewModel @Inject constructor(
    private val authRepository: AuthRepository,
    private val outboxRepository: OutboxRepository,
    private val sessionStore: SessionStore,
    private val syncEngine: SyncEngine,
) : ViewModel() {
    val syncProblem: StateFlow<SyncProblem?> = syncEngine.problem
    private val _state = MutableStateFlow(SessionUiState())
    val state: StateFlow<SessionUiState> = _state

    init {
        restore()
    }

    fun restore() {
        viewModelScope.launch {
            _state.update { it.copy(loading = true, error = null) }
            val auth = runCatching { authRepository.restore() }.getOrElse {
                authRepository.currentState()
            }
            _state.update {
                it.copy(
                    loading = false,
                    auth = auth,
                    offlineAccess = currentOfflineAccess(),
                )
            }
        }
    }

    fun login(email: String, password: String) {
        viewModelScope.launch {
            _state.update { it.copy(loading = true, error = null) }
            runCatching { authRepository.login(email, password) }
                .onSuccess { auth ->
                    _state.update {
                        it.copy(loading = false, auth = auth, error = null, offlineAccess = currentOfflineAccess(auth))
                    }
                }
                .onFailure { error ->
                    _state.update {
                        it.copy(loading = false, error = error.readable())
                    }
                }
        }
    }

    fun changePassword(current: String?, newPassword: String) {
        viewModelScope.launch {
            _state.update { it.copy(loading = true, error = null) }
            runCatching { authRepository.changePassword(current, newPassword) }
                .onSuccess { auth ->
                    _state.update { it.copy(loading = false, auth = auth, offlineAccess = currentOfflineAccess(auth)) }
                }
                .onFailure { error ->
                    _state.update { it.copy(loading = false, error = error.readable()) }
                }
        }
    }

    fun selectTenant(tenantId: String) {
        viewModelScope.launch {
            val auth = authRepository.selectTenant(tenantId)
            _state.update { it.copy(auth = auth, offlineAccess = currentOfflineAccess(auth)) }
        }
    }

    fun requestLogout() {
        viewModelScope.launch {
            val unsent = authRepository.unsentCount()
            if (unsent > 0) {
                _state.update { it.copy(logoutWarningUnsent = unsent) }
            } else {
                confirmLogout()
            }
        }
    }

    fun dismissLogoutWarning() {
        _state.update { it.copy(logoutWarningUnsent = null) }
    }

    fun confirmLogout() {
        viewModelScope.launch {
            authRepository.logout()
            syncEngine.clearProblem()
            _state.update {
                SessionUiState(
                    loading = false,
                    auth = authRepository.currentState(),
                )
            }
        }
    }

    private fun currentOfflineAccess(auth: AuthState? = _state.value.auth): OfflineAccess {
        val context = auth?.context
        val policy = OfflinePolicy(
            normalAccessHours = context?.offlinePolicy?.normalAccessHours ?: 72,
            medicalAccessHours = context?.offlinePolicy?.medicalAccessHours ?: 24,
        )
        return OfflineAccessPolicy.evaluate(
            sessionStore.snapshot().lastServerCheckEpochMs,
            System.currentTimeMillis(),
            policy,
        )
    }

    private fun Throwable.readable(): String = when (this) {
        is ApiException -> body?.message ?: message ?: "Request failed."
        else -> message ?: "Something went wrong."
    }
}
