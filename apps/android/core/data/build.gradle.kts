plugins {
    alias(libs.plugins.android.library)
    alias(libs.plugins.kotlin.serialization)
    alias(libs.plugins.ksp)
    alias(libs.plugins.hilt)
}

android {
    namespace = "com.clubviyo.player360.core.data"
    compileSdk {
        version = release(37) {
            minorApiLevel = 2
        }
    }

    defaultConfig {
        minSdk = libs.versions.minSdk.get().toInt()
        consumerProguardFiles("consumer-rules.pro")
        buildConfigField("String", "API_BASE_URL", "\"http://10.0.2.2:3001/\"")
    }

    buildTypes {
        debug {
            buildConfigField("String", "API_BASE_URL", "\"${debugApiBaseUrl()}\"")
        }
        release {
            buildConfigField("String", "API_BASE_URL", "\"${releaseApiBaseUrl()}\"")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        buildConfig = true
    }

    sourceSets {
        getByName("test").assets.directories.add("$projectDir/schemas")
        getByName("androidTest").assets.directories.add("$projectDir/schemas")
    }

    testOptions {
        unitTests.isIncludeAndroidResources = true
        unitTests.all { test ->
            val dependencyDir = System.getenv("ROBOLECTRIC_DEPENDENCY_DIR")
            if (!dependencyDir.isNullOrBlank()) {
                test.systemProperty("robolectric.dependency.dir", dependencyDir)
            }
            val repoUrl = System.getenv("ROBOLECTRIC_REPO_URL")
            if (!repoUrl.isNullOrBlank()) {
                test.systemProperty("robolectric.dependency.repo.url", repoUrl)
            }
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
    }
}

ksp {
    arg("room.schemaLocation", "$projectDir/schemas")
}

dependencies {
    implementation(project(":core:forms"))
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.security.crypto)
    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.kotlinx.serialization.json)

    implementation(libs.retrofit)
    implementation(libs.retrofit.kotlinx.serialization)
    implementation(libs.okhttp)
    implementation(libs.okhttp.logging)

    implementation(libs.androidx.room.runtime)
    implementation(libs.androidx.room.ktx)
    ksp(libs.androidx.room.compiler)
    implementation(libs.androidx.sqlite)
    implementation(libs.sqlcipher)

    implementation(libs.androidx.work.runtime)
    implementation(libs.androidx.hilt.work)
    ksp(libs.androidx.hilt.compiler)

    implementation(libs.hilt.android)
    ksp(libs.hilt.compiler)

    testImplementation(libs.junit)
    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.okhttp.mockwebserver)
    testImplementation(libs.robolectric)
    testImplementation(libs.androidx.test.core)
    testImplementation(libs.androidx.room.runtime)
    testImplementation(libs.androidx.sqlite)
}

// The default reaches the host from an emulator. For a USB phone, run `adb reverse tcp:3001 tcp:3001`
// and pass -PPLAYER360_DEBUG_API_BASE_URL=http://127.0.0.1:3001/
fun debugApiBaseUrl(): String {
    val raw = (findProperty("PLAYER360_DEBUG_API_BASE_URL") as String?)?.trim().orEmpty()
        .ifBlank { "http://10.0.2.2:3001/" }
    return if (raw.endsWith("/")) raw else "$raw/"
}

fun releaseApiBaseUrl(): String {
    val raw = (findProperty("PLAYER360_API_BASE_URL") as String?)?.trim().orEmpty()
        .ifBlank { "https://api.clubviyo.local/" }
    require(raw.startsWith("https://")) { "Release API URL must use HTTPS." }
    return if (raw.endsWith("/")) raw else "$raw/"
}
