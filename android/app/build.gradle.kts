import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Signing passwords never live in this repository.
// Put them in android/keystore.properties (git-ignored) as storePassword=... and keyPassword=...,
// or export SORA_KEYSTORE_PASSWORD and SORA_KEY_PASSWORD. A release build without them fails
// with the message below instead of falling back to a default.
val keystorePropsFile = rootProject.file("keystore.properties")
val keystoreProps = Properties().apply {
    if (keystorePropsFile.exists()) keystorePropsFile.inputStream().use { load(it) }
}
fun secretFrom(name: String, envName: String): String =
    (keystoreProps.getProperty(name) ?: System.getenv(envName) ?: "").trim()

val storePass = secretFrom("storePassword", "SORA_KEYSTORE_PASSWORD")
val keyPass = secretFrom("keyPassword", "SORA_KEY_PASSWORD")

gradle.taskGraph.whenReady {
    val releaseRequested = allTasks.any { it.name.contains("Release", ignoreCase = true) }
    if (releaseRequested && (storePass.isEmpty() || keyPass.isEmpty())) {
        throw GradleException(
            "Missing keystore passwords. Create android/keystore.properties with " +
                "storePassword=... and keyPassword=..., or set SORA_KEYSTORE_PASSWORD and " +
                "SORA_KEY_PASSWORD. They are deliberately not stored in the repository."
        )
    }
}

android {
    namespace = "dev.soraai.sora"
    compileSdk = 34

    defaultConfig {
        applicationId = "dev.soraai.sora"
        minSdk = 24
        targetSdk = 34
        versionCode = 9
        versionName = "1.7.0"
    }

    signingConfigs {
        create("release") {
            storeFile = file("../keystore/sora-release.jks")
            keyAlias = "sora"
            storePassword = storePass
            keyPassword = keyPass
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.12.0")
    implementation("androidx.appcompat:appcompat:1.6.1")
    implementation("androidx.recyclerview:recyclerview:1.3.2")
    implementation("androidx.drawerlayout:drawerlayout:1.2.0")
    implementation("com.google.android.gms:play-services-auth:20.7.0")
}
