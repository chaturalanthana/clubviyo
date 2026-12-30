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
    primaryContainer = Navy800,
    onPrimaryContainer = Color.White,
    secondary = Lime500,
    onSecondary = Navy950,
    secondaryContainer = Lime400,
    onSecondaryContainer = Navy950,
    tertiary = Lime700,
    background = SurfaceLight,
    onBackground = Ink,
    surface = SurfaceCard,
    onSurface = Ink,
    surfaceVariant = Color(0xFFE4EBF3),
    onSurfaceVariant = Muted,
    error = Danger,
    onError = Color.White,
    outline = Color(0xFFC5D0DC),
)

private val DarkColors = darkColorScheme(
    primary = Lime400,
    onPrimary = Navy950,
    primaryContainer = Navy800,
    onPrimaryContainer = Color.White,
    secondary = Lime500,
    onSecondary = Navy950,
    background = Navy950,
    onBackground = Color.White,
    surface = Navy900,
    onSurface = Color.White,
    surfaceVariant = Navy800,
    onSurfaceVariant = Color(0xFFC5D0DC),
    error = Color(0xFFFF8A80),
    onError = Navy950,
    outline = Navy700,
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
