# Sora native Android app

A real native Android app for Sora (Kotlin, plain Android views). It talks to the same
worker backend as the website, so accounts and chats are shared. No WebView, no Chrome.

## What it does now (1.7.0)

- Email and password sign-in against the same Firebase project the site uses, with the
  worker session cookie kept alive across restarts.
- Chat against `/api/chat`, with chat history saved to `/api/chats`.
- Sidebar drawer: account row, pinned chats, recent chats grouped by date (Today,
  Yesterday, Previous 7 days, Older), and a search box at the bottom that matches titles
  and the text of chats opened on the device.
- Chat titles name the conversation. A bare greeting like "hi" is not used as a title;
  the title comes from Sora's first reply instead.
- Long words and code break instead of pushing the screen sideways.

## Build

Requires JDK 17 and Android SDK 34.

```
export JAVA_HOME=/path/to/jdk17
export ANDROID_HOME=/path/to/android-sdk
gradle assembleRelease
```

The release build is signed with a keystore that is not in this repository; add your own
`keystore.properties` or signing config to build a signed APK.

Google sign-in is coded but hidden until the Android app is registered in the Firebase
project (package `dev.soraai.sora` plus the release SHA-1).
