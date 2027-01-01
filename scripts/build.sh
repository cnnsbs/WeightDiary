#!/usr/bin/env bash
# Weight Diary — builds app/ into an APK with the Android SDK build-tools (no Gradle).
# 체중일기 — app/ 폴더를 Android SDK build-tools로 APK로 만듭니다 (Gradle 불필요).
#
# Required / 필수
#   ANDROID_JAR        path to platforms/android-34/android.jar
#   BUILD_TOOLS        path to build-tools/<version>  (provides aapt2, d8, zipalign, apksigner)
#                      or set AAPT2 / D8 / ZIPALIGN / APKSIGNER individually.
#                      Without d8/apksigner you may set DX_JAR / UBER_SIGNER_JAR instead.
# Signing / 서명 (optional — without these a throw-away debug key is used)
#   KEYSTORE_FILE, KEYSTORE_PASSWORD, KEY_ALIAS, KEY_PASSWORD
# Version / 버전 (optional — defaults come from app/AndroidManifest.xml)
#   VERSION_NAME (e.g. 1.7.0), VERSION_CODE (e.g. 10700)
# Output / 결과
#   OUT_DIR (default: build/)  ->  $OUT_DIR/WeightDiary-<version>.apk
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP="$ROOT/app"
OUT="${OUT_DIR:-$ROOT/build}"
BT="${BUILD_TOOLS:-}"
: "${ANDROID_JAR:?Set ANDROID_JAR to platforms/android-34/android.jar}"

AAPT2="${AAPT2:-$BT/aapt2}"
D8="${D8:-$BT/d8}"
ZIPALIGN="${ZIPALIGN:-$BT/zipalign}"
APKSIGNER="${APKSIGNER:-$BT/apksigner}"

MANIFEST_NAME="$(sed -n 's/.*android:versionName="\([^"]*\)".*/\1/p' "$APP/AndroidManifest.xml" | head -1)"
MANIFEST_CODE="$(sed -n 's/.*android:versionCode="\([^"]*\)".*/\1/p' "$APP/AndroidManifest.xml" | head -1)"
VERSION_NAME="${VERSION_NAME:-$MANIFEST_NAME}"
VERSION_CODE="${VERSION_CODE:-$MANIFEST_CODE}"

echo "==> Weight Diary $VERSION_NAME (code $VERSION_CODE)"
rm -rf "$OUT/tmp"
mkdir -p "$OUT/tmp/classes" "$OUT/tmp/dex"
TMP="$OUT/tmp"

echo "==> resources"
"$AAPT2" compile --dir "$APP/res" -o "$TMP/res.zip"
"$AAPT2" link -o "$TMP/base.apk" -I "$ANDROID_JAR" \
  --manifest "$APP/AndroidManifest.xml" -A "$APP/assets" "$TMP/res.zip" \
  --min-sdk-version 24 --target-sdk-version 34 \
  --version-code "$VERSION_CODE" --version-name "$VERSION_NAME" --replace-version

echo "==> java"
javac -nowarn -encoding UTF-8 --release 8 -cp "$ANDROID_JAR" -d "$TMP/classes" \
  $(find "$APP/src" -name '*.java')

echo "==> dex"
if [ -x "$D8" ]; then
  "$D8" --release --min-api 24 --lib "$ANDROID_JAR" --output "$TMP/dex" \
    $(find "$TMP/classes" -name '*.class')
elif [ -n "${DX_JAR:-}" ]; then
  java -cp "$DX_JAR" com.android.dx.command.Main --dex --min-sdk-version=24 \
    --output="$TMP/dex/classes.dex" "$TMP/classes"
else
  echo "No d8 found (set BUILD_TOOLS, D8 or DX_JAR)" >&2; exit 1
fi
(cd "$TMP/dex" && zip -q -X "$TMP/base.apk" classes.dex)

echo "==> sign"
if [ -z "${KEYSTORE_FILE:-}" ]; then
  echo "    KEYSTORE_FILE not set: signing with a throw-away debug key (not for release)"
  KEYSTORE_FILE="$TMP/debug.jks"; KEYSTORE_PASSWORD=android; KEY_PASSWORD=android; KEY_ALIAS=debug
  keytool -genkeypair -keystore "$KEYSTORE_FILE" -storepass android -keypass android -alias debug \
    -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Debug" >/dev/null 2>&1
fi
: "${KEYSTORE_PASSWORD:?Set KEYSTORE_PASSWORD}"; : "${KEY_ALIAS:?Set KEY_ALIAS}"
KEY_PASSWORD="${KEY_PASSWORD:-$KEYSTORE_PASSWORD}"
export KEYSTORE_PASSWORD KEY_PASSWORD

FINAL="$OUT/WeightDiary-$VERSION_NAME.apk"
rm -f "$FINAL"
if [ -x "$APKSIGNER" ] && [ -x "$ZIPALIGN" ]; then
  "$ZIPALIGN" -p -f 4 "$TMP/base.apk" "$TMP/aligned.apk"
  "$APKSIGNER" sign --ks "$KEYSTORE_FILE" --ks-key-alias "$KEY_ALIAS" \
    --ks-pass env:KEYSTORE_PASSWORD --key-pass env:KEY_PASSWORD \
    --out "$FINAL" "$TMP/aligned.apk"
  "$APKSIGNER" verify "$FINAL"
elif [ -n "${UBER_SIGNER_JAR:-}" ]; then
  java -jar "$UBER_SIGNER_JAR" -a "$TMP/base.apk" -o "$TMP/signed" --ks "$KEYSTORE_FILE" \
    --ksAlias "$KEY_ALIAS" --ksPass "$KEYSTORE_PASSWORD" --ksKeyPass "$KEY_PASSWORD" >/dev/null
  mv "$TMP/signed/base-aligned-signed.apk" "$FINAL"
else
  echo "No apksigner/zipalign found (set BUILD_TOOLS or UBER_SIGNER_JAR)" >&2; exit 1
fi

rm -rf "$TMP"
echo "==> done: $FINAL"
