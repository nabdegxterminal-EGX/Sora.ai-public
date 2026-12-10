#!/usr/bin/env bash
# Publishes one built APK as the site's download: the file itself, and the version manifest beside it.
#
# The download route (/download/sora.apk) and the in-app "Check for updates" both read these two files,
# so they must change together. Publishing by hand is how the app came to say "you are on the newest
# build" while a newer APK existed: the file had been sent to the user but never put here.
#
#   scripts/publish-apk.sh /path/to/app-release.apk
#
# Version, size and hash come from the APK itself, never from a typed-in number.
set -euo pipefail

APK="${1:-}"
if [ -z "$APK" ] || [ ! -f "$APK" ]; then
  echo "usage: scripts/publish-apk.sh /path/to/app-release.apk" >&2
  exit 2
fi

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT_APK="$ROOT/public/sora-android.apk"
OUT_JSON="$ROOT/public/sora-apk.json"

AAPT="$(ls "${ANDROID_HOME:-/home/sandbox/android-sdk}"/build-tools/*/aapt2 2>/dev/null | tail -1 || true)"
if [ -z "$AAPT" ]; then
  echo "aapt2 not found: set ANDROID_HOME to the Android SDK" >&2
  exit 3
fi

BADGING="$("$AAPT" dump badging "$APK")"
VERSION_CODE="$(printf '%s\n' "$BADGING" | sed -n "s/.*versionCode='\([0-9]*\)'.*/\1/p" | head -1)"
VERSION_NAME="$(printf '%s\n' "$BADGING" | sed -n "s/.*versionName='\([^']*\)'.*/\1/p" | head -1)"
if [ -z "$VERSION_CODE" ] || [ -z "$VERSION_NAME" ]; then
  echo "could not read the version out of $APK" >&2
  exit 4
fi

# The manifest must never describe an older build than the file beside it, so the file goes first and
# the manifest is written from what was just copied.
cp "$APK" "$OUT_APK"
BYTES="$(wc -c < "$OUT_APK" | tr -d ' ')"
SHA="$(sha256sum "$OUT_APK" | cut -d' ' -f1)"
BUILT_AT="$(date -u +%Y-%m-%dT%H:%M:%S.000Z)"

cat > "$OUT_JSON" <<JSON
{
  "version": "$VERSION_NAME",
  "versionCode": $VERSION_CODE,
  "bytes": $BYTES,
  "sha256": "$SHA",
  "builtAt": "$BUILT_AT",
  "url": "/download/sora.apk",
  "fileName": "sora-$VERSION_NAME.apk"
}
JSON

echo "published $VERSION_NAME (versionCode $VERSION_CODE), $BYTES bytes, sha256 $SHA"
echo "  file:     public/sora-android.apk"
echo "  manifest: public/sora-apk.json"
