package com.clubviyo.player360.core.data.api

class ApiException(
    val status: Int,
    val body: ApiErrorBody?,
    message: String,
) : Exception(message)
