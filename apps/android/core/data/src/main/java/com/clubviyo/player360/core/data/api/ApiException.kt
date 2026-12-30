package com.clubviyo.player360.core.data.api

import java.io.IOException

class ApiException(
    val status: Int,
    val body: ApiErrorBody?,
    message: String,
) : Exception(message)

/** The server could not answer right now. An [IOException] so that OkHttp can pass it to the caller. */
class ServerUnavailableException : IOException("The server is unavailable.")

fun isTemporaryServerError(status: Int): Boolean = status == 408 || status == 429 || status >= 500
