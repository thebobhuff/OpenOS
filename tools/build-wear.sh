#!/bin/sh
set -eu

cd "$(dirname "$0")/.."
sdk=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}
if [ -z "$sdk" ]; then
    printf '%s\n' 'Set ANDROID_HOME to an Android SDK with platform 36 and build-tools 36.0.0.' >&2
    exit 1
fi

export PATH="${JAVA_HOME:+$JAVA_HOME/bin:}$PATH"
tools="$sdk/build-tools/36.0.0"
platform="$sdk/platforms/android-36/android.jar"
output=build/wear
mkdir -p "$output"
work=$(mktemp -d "$output/apk.XXXXXX")
trap 'rm -rf "$work"' EXIT
mkdir "$work/classes" "$work/dex" "$work/assets"
if [ -n "${BOBOS_WEAR_MUSE_TOKEN_FILE:-}" ]; then
    cp "$BOBOS_WEAR_MUSE_TOKEN_FILE" "$work/assets/muse-token"
fi

"$tools/aapt2" compile --dir wear/res -o "$work/resources.zip"
"$tools/aapt2" link -I "$platform" --manifest wear/AndroidManifest.xml -A "$work/assets" \
    -o "$work/unsigned.apk" "$work/resources.zip"
javac --release 8 -classpath "$platform" -d "$work/classes" \
    wear/src/io/openos/bobos/*.java
jar cf "$work/classes.jar" -C "$work/classes" .
"$tools/d8" --lib "$platform" --min-api 28 --output "$work/dex" "$work/classes.jar"
python3 - "$work/unsigned.apk" "$work/dex/classes.dex" <<'PY'
import sys
from zipfile import ZipFile

with ZipFile(sys.argv[1], "a") as apk:
    apk.write(sys.argv[2], "classes.dex")
PY
"$tools/zipalign" -f 4 "$work/unsigned.apk" "$work/aligned.apk"

key="$output/debug.keystore"
if [ ! -f "$key" ]; then
    keytool -genkeypair -keystore "$key" -storepass android -keypass android \
        -alias androiddebugkey -keyalg RSA -keysize 2048 -validity 10000 \
        -dname 'CN=BobOS Development'
fi
"$tools/apksigner" sign --ks "$key" --ks-pass pass:android --key-pass pass:android \
    --out "$work/BobOS.apk" "$work/aligned.apk"
"$tools/apksigner" verify "$work/BobOS.apk"
mv -f "$work/BobOS.apk" "$output/BobOS.apk"
printf 'Built %s\n' "$output/BobOS.apk"
