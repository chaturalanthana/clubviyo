package com.clubviyo.player360.core.designsystem.time

import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/**
 * Formats API timestamps in the club timezone. Screens should not show raw ISO strings.
 */
object ClubDateTimes {
    const val DEFAULT_ZONE: String = "Asia/Colombo"

    private val dateTimeFormat: DateTimeFormatter =
        DateTimeFormatter.ofPattern("EEE d MMM yyyy, h:mm a", Locale.UK)
    private val dateFormat: DateTimeFormatter =
        DateTimeFormatter.ofPattern("EEE d MMM yyyy", Locale.UK)
    private val timeFormat: DateTimeFormatter =
        DateTimeFormatter.ofPattern("h:mm a", Locale.UK)

    fun zone(zoneId: String?): ZoneId =
        runCatching { ZoneId.of(zoneId?.takeIf { it.isNotBlank() } ?: DEFAULT_ZONE) }
            .getOrElse { ZoneId.of(DEFAULT_ZONE) }

    fun dateTime(iso: String?, zoneId: String? = DEFAULT_ZONE): String {
        val instant = parseInstant(iso) ?: return iso.orEmpty()
        return dateTimeFormat.format(instant.atZone(zone(zoneId)))
    }

    fun date(iso: String?, zoneId: String? = DEFAULT_ZONE): String {
        if (iso.isNullOrBlank()) return ""
        parseInstant(iso)?.let { return dateFormat.format(it.atZone(zone(zoneId))) }
        return runCatching { dateFormat.format(LocalDate.parse(iso.take(10))) }.getOrDefault(iso)
    }

    fun time(iso: String?, zoneId: String? = DEFAULT_ZONE): String {
        val instant = parseInstant(iso) ?: return iso.orEmpty()
        return timeFormat.format(instant.atZone(zone(zoneId)))
    }

    private fun parseInstant(iso: String?): Instant? {
        if (iso.isNullOrBlank()) return null
        return runCatching { Instant.parse(iso) }.getOrNull()
            ?: runCatching { Instant.parse("${iso}Z") }.getOrNull()
    }
}
