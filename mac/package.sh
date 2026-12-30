#!/bin/bash
set -euo pipefail
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
here="$(cd "$(dirname "$0")" && pwd -P)"
root="$(dirname "$here")"
dist="$root/dist"

app="$("$here/build.sh")"
"$here/check.sh" "$app"
name="$(plutil -extract CFBundleName raw -o - "$app/Contents/Info.plist")"
version="$(plutil -extract CFBundleShortVersionString raw -o - "$app/Contents/Info.plist")"
if [[ ! "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo '请在 Info.plist 中填写三段式版本号。' >&2
  exit 2
fi

tmp="$(mktemp -d "$dist/.package.XXXXXXXX")"
trap 'rm -rf "$tmp"' EXIT
image="$name-$version-macOS-$(uname -m).dmg"
mkdir "$tmp/payload"
ditto --norsrc --noextattr --noacl "$app" "$tmp/payload/$name.app"
ln -s /Applications "$tmp/payload/Applications"
printf '%s %s\n\n' "$name" "$version" > "$tmp/payload/使用说明.txt"
cat "$root/使用说明.txt" >> "$tmp/payload/使用说明.txt"
codesign --verify --deep --strict "$tmp/payload/$name.app"
hdiutil create -quiet -fs HFS+ -nospotlight -volname "$name" -srcfolder "$tmp/payload" -format UDZO "$tmp/$image"
hdiutil verify -quiet "$tmp/$image"
(cd "$tmp" && shasum -a 256 "$image" > SHA256SUMS.txt)
mv -f "$tmp/$image" "$tmp/SHA256SUMS.txt" "$dist/"
printf '%s\n' "$dist/$image" "$dist/SHA256SUMS.txt"
