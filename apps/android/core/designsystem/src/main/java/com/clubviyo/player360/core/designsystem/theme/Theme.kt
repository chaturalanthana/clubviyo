package com.clubviyo.player360.core.designsystem.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

private val LightColors = lightColorScheme(
    primary = Navy900,
    onPrimary = Color.White,
    primaryContainer = Color(0xFFD6E2F0),
    onPrimaryContainer = Navy950,
    inversePrimary = Lime400,
    secondary = Lime700,
    onSecondary = Color.White,
    secondaryContainer = Lime400,
    onSecondaryContainer = Navy950,
    tertiary = Navy700,
    onTertiary = Color.White,
    tertiaryContainer = Color(0xFFD6E2F0),
    onTertiaryContainer = Navy950,
    background = SurfaceLight,
    onBackground = Ink,
    surface = SurfaceCard,
    onSurface = Ink,
    surfaceVariant = Color(0xFFE4EBF3),
    onSurfaceVariant = Muted,
    surfaceTint = Color.Transparent,
    inverseSurface = Navy900,
    inverseOnSurface = Color.White,
    error = Danger,
    onError = Color.White,
    errorContainer = Color(0xFFF9DEDC),
    onErrorContainer = Color(0xFF410E0B),
    outline = Color(0xFFC5D0DC),
    outlineVariant = Color(0xFFD5DEE8),
    scrim = Color(0xFF06101C),
    surfaceBright = Color.White,
    surfaceDim = Color(0xFFD9E1EA),
    surfaceContainerLowest = Color.White,
    surfaceContainerLow = Color(0xFFF7FAFC),
    surfaceContainer = Color(0xFFEEF3F8),
    surfaceContainerHigh = Color(0xFFE6EDF4),
    surfaceContainerHighest = Color(0xFFDCE5EF),
)

private val DarkColors = darkColorScheme(
    primary = Lime400,
    onPrimary = Navy950,
    primaryContainer = Navy800,
    onPrimaryContainer = Color.White,
    inversePrimary = Navy900,
    secondary = Lime500,
    onSecondary = Navy950,
    secondaryContainer = Color(0xFF3D4F12),
    onSecondaryContainer = Lime400,
    tertiary = Color(0xFF9BB6D6),
    onTertiary = Navy950,
    tertiaryContainer = Navy800,
    onTertiaryContainer = Color.White,
    background = Navy950,
    onBackground = Color.White,
    surface = Navy900,
    onSurface = Color.White,
    surfaceVariant = Navy800,
    onSurfaceVariant = Color(0xFFC5D0DC),
    surfaceTint = Color.Transparent,
    inverseSurface = Color(0xFFE6EDF4),
    inverseOnSurface = Navy950,
    error = Color(0xFFFF8A80),
    onError = Navy950,
    errorContainer = Color(0xFF8C1D18),
    onErrorContainer = Color(0xFFF9DEDC),
    outline = Navy700,
    outlineVariant = Color(0xFF2A4A73),
    scrim = Color.Black,
    surfaceBright = Navy700,
    surfaceDim = Navy950,
    surfaceContainerLowest = Color(0xFF040B14),
    surfaceContainerLow = Color(0xFF0A1A30),
    surfaceContainer = Navy900,
    surfaceContainerHigh = Color(0xFF15345C),
    surfaceContainerHighest = Navy800,
)

@Composable
fun Player360Theme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit,
) {
    MaterialTheme(
        colorScheme = if (darkTheme) DarkColors else LightColors,
        typography = Player360Typography,
        content = content,
    )
}
