# Sora for Android (native)

A native Android app for Sora. It is not a WebView wrapper and it never opens the site in a browser.

## Stack

Kotlin, plain Android views, no third-party runtime SDKs. Gradle 8.7, AGP 8.5.2, Kotlin 1.9.24, compileSdk 34, minSdk 24.

## How it talks to Sora

1. `POST https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=<web api key>` gets a Firebase ID token (email/password).
2. `POST https://sora.sora-ai.workers.dev/api/session` with `{"idToken": "..."}` sets the `sora_session` cookie. The app keeps the cookie in memory and the refresh token on the device.
3. Chat: `POST /api/chat` with `{message, history}` returns `{reply}`.
4. History: `GET /api/chats`, `GET /api/chats/{id}`, `POST /api/chats`, `DELETE /api/chats/{id}`.

Same endpoints the website uses, so accounts, chat history and provider routing stay shared with the web app.

## Build

```
export JAVA_HOME=/path/to/jdk17
export ANDROID_HOME=/path/to/android-sdk
echo "sdk.dir=$ANDROID_HOME" > local.properties
gradle assembleRelease
# -> app/build/outputs/apk/release/app-release.apk
```

Signing uses `keystore/sora-release.jks` (alias `sora`, passwords in `app/build.gradle.kts`). Keep that keystore: an update only installs over an existing copy when it is signed with the same key.

## What v1 does

- Email/password sign in and sign up, session restored on launch.
- Chat against the live Sora backend.
- Chat history: list, open, delete. Chats are saved to the same store the website uses.
- Arabic/English switch, black-and-white theme, Sora launcher icon.

## Not in v1 yet

Google sign-in (needs the Google Sign-In SDK, SHA-1 registration and the provider enabled for the Android app), images, Python tab, tools, Labs, voice, personas, share links, guest mode.
