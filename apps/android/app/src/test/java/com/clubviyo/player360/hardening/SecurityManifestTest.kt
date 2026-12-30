package com.clubviyo.player360.hardening

import android.app.Application
import android.content.pm.ApplicationInfo
import androidx.test.core.app.ApplicationProvider
import java.io.File
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = Application::class)
class SecurityManifestTest {
    @Test
    fun backupsAreDisabled() {
        val context = ApplicationProvider.getApplicationContext<Application>()
        val flags = context.applicationInfo.flags
        assertFalse(flags and ApplicationInfo.FLAG_ALLOW_BACKUP != 0)
    }

    @Test
    fun mainActivitySourceSetsFlagSecure() {
        val source = File("src/main/java/com/clubviyo/player360/MainActivity.kt").readText()
        assertTrue(source.contains("FLAG_SECURE"))
    }

    @Test
    fun releaseManifestSourceDisallowsCleartextAndBackup() {
        val manifest = File("src/main/AndroidManifest.xml").readText()
        assertTrue(manifest.contains("android:allowBackup=\"false\""))
        assertTrue(manifest.contains("android:usesCleartextTraffic=\"false\""))
        val debugManifest = File("src/debug/AndroidManifest.xml").readText()
        assertTrue(debugManifest.contains("android:usesCleartextTraffic=\"true\""))
        val releaseNetwork = File("src/main/res/xml/network_security_config.xml").readText()
        assertTrue(releaseNetwork.contains("cleartextTrafficPermitted=\"false\""))
        val debugNetwork = File("src/debug/res/xml/network_security_config.xml").readText()
        assertTrue(debugNetwork.contains("10.0.2.2"))
    }
}
