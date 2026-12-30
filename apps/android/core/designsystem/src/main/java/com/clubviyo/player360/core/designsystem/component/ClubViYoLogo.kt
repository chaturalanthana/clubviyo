package com.clubviyo.player360.core.designsystem.component

import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.height
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.clubviyo.player360.core.designsystem.R

enum class ClubViYoLogoStyle {
    HorizontalOnDark,
    HorizontalWhite,
    StackedOnDark,
    StackedColor,
    SymbolOnDark,
    SymbolWhite,
    SymbolColor,
}

@Composable
fun ClubViYoLogo(
    style: ClubViYoLogoStyle = ClubViYoLogoStyle.HorizontalOnDark,
    modifier: Modifier = Modifier,
    height: Dp = 48.dp,
    contentDescription: String = "ClubViYo",
) {
    val resId = when (style) {
        ClubViYoLogoStyle.HorizontalOnDark -> R.drawable.clubviyo_horizontal_on_dark
        ClubViYoLogoStyle.HorizontalWhite -> R.drawable.clubviyo_horizontal_white
        ClubViYoLogoStyle.StackedOnDark -> R.drawable.clubviyo_stacked_on_dark
        ClubViYoLogoStyle.StackedColor -> R.drawable.clubviyo_stacked_color
        ClubViYoLogoStyle.SymbolOnDark -> R.drawable.clubviyo_symbol_on_dark
        ClubViYoLogoStyle.SymbolWhite -> R.drawable.clubviyo_symbol_white
        ClubViYoLogoStyle.SymbolColor -> R.drawable.clubviyo_symbol_color
    }
    Image(
        painter = painterResource(resId),
        contentDescription = contentDescription,
        modifier = modifier.height(height),
        contentScale = ContentScale.Fit,
    )
}
