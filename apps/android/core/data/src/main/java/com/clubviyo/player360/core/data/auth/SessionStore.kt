package com.clubviyo.player360.core.data.auth

import com.clubviyo.player360.core.data.api.MembershipDto
import com.clubviyo.player360.core.data.api.UserDto

data class SessionSnapshot(
    val accessToken: String?,
    val user: UserDto?,
    val memberships: List<MembershipDto>,
    val tenantId: String?,
    val lastServerCheckEpochMs: Long?,
)

interface SessionStore {
    fun snapshot(): SessionSnapshot
    fun saveLogin(
        accessToken: String,
        user: UserDto,
        memberships: List<MembershipDto>,
        tenantId: String?,
    )
    fun saveAccessToken(accessToken: String)
    fun saveTenant(tenantId: String)
    fun saveUser(user: UserDto)
    fun markServerCheck(epochMs: Long)
    fun clearSessionSecrets()
}
