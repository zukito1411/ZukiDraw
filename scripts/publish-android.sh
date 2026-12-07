#!/usr/bin/env bash
set -euo pipefail
umask 077
export LC_ALL=C

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
sdk="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-}}"
: "${sdk:?Set the Android SDK path.}"
: "${GITHUB_REPOSITORY:?Set the release repository.}"
: "${GITHUB_SHA:?Set the release commit.}"
: "${GITHUB_RUN_NUMBER:?Set the release number.}"
signer="$sdk/build-tools/36.0.0/apksigner"
version="1.0.$GITHUB_RUN_NUMBER"
tag="android-v$version"
asset="ZukiDraw-$version.apk"
apk="build/android/$asset"
vault_tag="zukidraw-private-signing-vault-v1"
vault_file="ZukiDraw-private-signing-vault-v1.tar.gz"
release_pattern='^android-v1\.0\.[0-9]+$'
scratch="$(mktemp -d)"
trap 'rm -rf -- "$scratch"' EXIT
key="$scratch/keystore"
alias=zukidraw

fail() { echo "::error::$*" >&2; exit 1; }

list_releases() {
  gh api --paginate --slurp "repos/$GITHUB_REPOSITORY/releases?per_page=100"
}

releases="$(list_releases)"
vault="$(jq -c --arg tag "$vault_tag" '.[][] | select(.tag_name == $tag)' <<< "$releases")"
published="$(jq -c --arg pattern "$release_pattern" \
  '[.[][] | select(.draft == false and (.tag_name | test($pattern)))]' <<< "$releases")"
new_vault=false

if [[ -n "$vault" ]]; then
  [[ "$(jq -r '.draft' <<< "$vault")" == true ]] || fail "The signing backup must be a private draft."
fi

if [[ -n "$vault" ]] && jq -e --arg file "$vault_file" 'any(.assets[]; .name == $file and .size > 0)' <<< "$vault" >/dev/null; then
  gh release download "$vault_tag" --pattern "$vault_file" --dir "$scratch"
  for part in keystore store-password key-alias key-password; do
    tar -xOzf "$scratch/$vault_file" "$part" > "$scratch/$part"
    test -s "$scratch/$part" || fail "The signing backup is incomplete."
  done
  ZUKIDRAW_STORE_PASSWORD="$(cat "$scratch/store-password")"
  alias="$(cat "$scratch/key-alias")"
  ZUKIDRAW_KEY_PASSWORD="$(cat "$scratch/key-password")"
elif [[ -n "${ANDROID_KEYSTORE_BASE64:-}${ANDROID_KEYSTORE_PASSWORD:-}${ANDROID_KEY_ALIAS:-}${ANDROID_KEY_PASSWORD:-}" ]]; then
  [[ -n "${ANDROID_KEYSTORE_BASE64:-}" && -n "${ANDROID_KEYSTORE_PASSWORD:-}" &&
     -n "${ANDROID_KEY_ALIAS:-}" && -n "${ANDROID_KEY_PASSWORD:-}" ]] || fail "Configure all four signing secrets together."
  printf '%s' "$ANDROID_KEYSTORE_BASE64" | base64 --decode > "$key"
  alias="$ANDROID_KEY_ALIAS"
  ZUKIDRAW_STORE_PASSWORD="$ANDROID_KEYSTORE_PASSWORD"
  ZUKIDRAW_KEY_PASSWORD="$ANDROID_KEY_PASSWORD"
else
  jq -e 'length == 0' <<< "$published" >/dev/null || fail "Restore the original ZukiDraw signing key before releasing."
  if [[ -n "$vault" ]]; then
    jq -e '(.assets | length) == 0' <<< "$vault" >/dev/null || fail "The signing backup contains an unexpected asset."
  fi
  new_vault=true
  ZUKIDRAW_STORE_PASSWORD="$(openssl rand -hex 32)"
  ZUKIDRAW_KEY_PASSWORD="$ZUKIDRAW_STORE_PASSWORD"
fi

printf '::add-mask::%s\n' "$ZUKIDRAW_STORE_PASSWORD" "$ZUKIDRAW_KEY_PASSWORD"
export ZUKIDRAW_STORE_PASSWORD ZUKIDRAW_KEY_PASSWORD
if [[ "$new_vault" == true ]]; then
  keytool -genkeypair -storetype PKCS12 -keystore "$key" -alias "$alias" \
    -storepass:env ZUKIDRAW_STORE_PASSWORD -keyalg RSA -keysize 3072 -validity 10000 -dname 'CN=ZukiDraw' -noprompt
fi

expected="$(keytool -exportcert -keystore "$key" -alias "$alias" -storepass:env ZUKIDRAW_STORE_PASSWORD |
  sha256sum | cut -d' ' -f1)"
[[ "$expected" =~ ^[a-f0-9]{64}$ ]] || fail "Could not identify the APK signing certificate."
jq -e --arg cert "Signer SHA-256: $expected" 'all(.[]; (.body // "" | split("\n") | index($cert)) != null)' \
  <<< "$published" >/dev/null || fail "The signing certificate differs from an existing ZukiDraw release."

"$signer" sign --ks "$key" --ks-key-alias "$alias" --ks-pass env:ZUKIDRAW_STORE_PASSWORD \
  --key-pass env:ZUKIDRAW_KEY_PASSWORD --out "$apk" build/android/ZukiDraw-unsigned.apk
actual="$("$signer" verify --print-certs "$apk" | awk '/Signer #1 certificate SHA-256 digest:/ {print $NF}')"
[[ "$actual" == "$expected" ]] || fail "APK signature verification failed."
"$sdk/build-tools/36.0.0/zipalign" -c 4 "$apk"

if [[ "$new_vault" == true ]]; then
  printf '%s\n' "$ZUKIDRAW_STORE_PASSWORD" > "$scratch/store-password"
  printf '%s\n' "$ZUKIDRAW_KEY_PASSWORD" > "$scratch/key-password"
  printf '%s\n' "$alias" > "$scratch/key-alias"
  tar -czf "$scratch/$vault_file" -C "$scratch" keystore key-alias store-password key-password
  if [[ -z "$vault" ]]; then
    gh release create "$vault_tag" "$scratch/$vault_file" --draft \
      --title 'Private ZukiDraw signing backup' --notes 'Permanent signing key for ZukiDraw. Keep this release as a private draft.'
  else
    gh release upload "$vault_tag" "$scratch/$vault_file"
  fi
  gh release view "$vault_tag" --json isDraft,assets |
    jq -e --arg file "$vault_file" '.isDraft and any(.assets[]; .name == $file and .size > 0)' >/dev/null ||
    fail "The private signing backup could not be verified."
fi

printf '%s\n' "- **Android phones and tablets** Download $asset." '' \
  "Commit: $GITHUB_SHA" "Signer SHA-256: $expected" > "$scratch/release-notes.md"
existing="$(jq -c --arg tag "$tag" '.[][] | select(.tag_name == $tag)' <<< "$releases")"
latest=(--latest=false)
if [[ "$(gh api "repos/$GITHUB_REPOSITORY/git/ref/heads/main" --jq .object.sha)" == "$GITHUB_SHA" ]]; then
  latest=(--latest)
fi

if [[ -z "$existing" ]]; then
  gh release create "$tag" "$apk" --target "$GITHUB_SHA" "${latest[@]}" \
    --title "ZukiDraw $version" --notes-file "$scratch/release-notes.md"
else
  jq -e --arg commit "Commit: $GITHUB_SHA" '(.body // "" | split("\n") | index($commit)) != null' \
    <<< "$existing" >/dev/null || fail "The release tag belongs to a different commit."
  if ! jq -e --arg asset "$asset" 'any(.assets[]; .name == $asset and .size > 0)' <<< "$existing" >/dev/null; then
    gh release upload "$tag" "$apk" --clobber
  fi
  if [[ "$(jq -r '.draft' <<< "$existing")" == true ]]; then
    gh release edit "$tag" --draft=false "${latest[@]}"
  fi
fi

gh release view "$tag" --json isDraft,assets,url |
  jq -er --arg asset "$asset" 'select(.isDraft == false and any(.assets[]; .name == $asset and .size > 0)) | .url' ||
  fail "The signed APK was not published."

releases="$(list_releases)"
expired="$(jq -r --arg pattern "$release_pattern" '
  [.[][] | select(.draft == false and (.published_at | type == "string") and (.tag_name | test($pattern)))]
  | sort_by(.published_at, .id) | reverse | .[5:][] | [.id, .tag_name] | @tsv
' <<< "$releases")"
while IFS=$'\t' read -r id old_tag; do
  [[ -n "$id" ]] || continue
  [[ "$id" =~ ^[0-9]+$ ]] || fail "Invalid release ID."
  info="$(gh api "repos/$GITHUB_REPOSITORY/releases/$id")"
  if jq -e --arg tag "$old_tag" '.draft == false and .tag_name == $tag' <<< "$info" >/dev/null; then
    gh api --method DELETE "repos/$GITHUB_REPOSITORY/releases/$id" --silent
    echo "Deleted old APK release $old_tag."
  fi
done <<< "$expired"
