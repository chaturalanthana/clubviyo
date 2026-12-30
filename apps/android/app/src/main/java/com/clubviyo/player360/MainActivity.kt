package com.clubviyo.player360

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import com.clubviyo.player360.core.designsystem.theme.Player360Theme
import com.clubviyo.player360.ui.Player360Root
import dagger.hilt.android.AndroidEntryPoint

@AndroidEntryPoint
class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            Player360Theme {
                Player360Root()
            }
        }
    }
}
