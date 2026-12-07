#!/usr/bin/env bash
set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
sdk="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-}}"
: "${sdk:?Set ANDROID_HOME or ANDROID_SDK_ROOT to an installed Android SDK.}"
tools="$sdk/build-tools/36.0.0"
platform="$sdk/platforms/android-35/android.jar"
version_code="${ZUKIDRAW_VERSION_CODE:-1}"

if [[ ! "$version_code" =~ ^[1-9][0-9]{0,8}$ ]]; then
  echo "ZUKIDRAW_VERSION_CODE must be a positive Android version code." >&2
  exit 1
fi
test -f "$platform"
test -x "$tools/aapt2"
mkdir -p build/android
intermediate="$(mktemp -d)"
trap 'rm -rf -- "$intermediate"' EXIT
mkdir -p "$intermediate/classes" "$intermediate/dex"

"$tools/aapt2" compile --dir android/res -o "$intermediate/resources.zip"
"$tools/aapt2" link -I "$platform" --manifest android/AndroidManifest.xml \
  --min-sdk-version 24 --target-sdk-version 35 \
  --version-code "$version_code" --version-name "1.0.$version_code" \
  -A web -o "$intermediate/app.apk" "$intermediate/resources.zip"

mapfile -d '' -t sources < <(find android/java -type f -name '*.java' -print0)
# Keep javac's Java 8 runtime types available for lambda bytecode. D8 desugars it for Android.
javac --release 8 -encoding UTF-8 -classpath "$platform" -d "$intermediate/classes" "${sources[@]}"
mapfile -d '' -t classes < <(find "$intermediate/classes" -type f -name '*.class' -print0)
"$tools/d8" --release --min-api 24 --lib "$platform" --output "$intermediate/dex" "${classes[@]}"
zip -j -q "$intermediate/app.apk" "$intermediate/dex/classes.dex"
"$tools/zipalign" -f 4 "$intermediate/app.apk" build/android/ZukiDraw-unsigned.apk
