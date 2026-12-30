#!/bin/bash
set -euo pipefail
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
if [[ $# -gt 1 || ( $# -eq 1 && "$1" != /*.app ) ]]; then
  echo '可选参数为目标 .app 的绝对路径。' >&2
  exit 2
fi
here="$(cd "$(dirname "$0")" && pwd -P)"
root="$(dirname "$here")"
runtime="$root/runtime"
if [[ ! -s "$runtime/main.mjs" || -n "$(find "$runtime" -type l -print -quit)" ]]; then
  echo 'runtime 缺少入口文件或包含符号链接。' >&2
  exit 2
fi
name="$(plutil -extract name raw -o - "$runtime/product.json")"
if [[ -z "$name" || "$name" == .* || "$name" == */* || "$name" == *:* || "$name" =~ [[:cntrl:]] ]]; then
  echo '请检查 runtime/product.json 中的应用名称。' >&2
  exit 2
fi
out="${1:-$root/dist/$name.app}"
id="$(plutil -extract CFBundleIdentifier raw -o - "$here/Info.plist")"
if [[ -e "$out" || -L "$out" ]]; then
  if [[ -L "$out" || ! -d "$out" || "$(plutil -extract CFBundleIdentifier raw -o - "$out/Contents/Info.plist" 2>/dev/null || :)" != "$id" ]]; then
    echo '目标已存在且不是此启动器，请换一个路径。' >&2
    exit 2
  fi
fi
parent="$(dirname "$out")"
mkdir -p "$parent"
tmp="$(mktemp -d "$parent/.codex-inline-build.XXXXXXXX")"
cleanup() {
  if [[ -d "$tmp/previous.app" && ! -e "$out" ]]; then
    mv "$tmp/previous.app" "$out" || return 1
  fi
  rm -rf "$tmp"
}
trap cleanup EXIT
bundle="$tmp/Launcher.app"
resources="$bundle/Contents/Resources"
mkdir -p "$bundle/Contents/MacOS" "$resources/runtime" "$tmp/AppIcon.iconset"
cp "$here/Info.plist" "$bundle/Contents/Info.plist"
for key in CFBundleName CFBundleDisplayName CFBundleExecutable; do
  plutil -insert "$key" -string "$name" "$bundle/Contents/Info.plist"
done
cp -R "$runtime/." "$resources/runtime/"
find "$resources" \( -name .DS_Store -o -name '._*' \) -type f -delete
flags=(-swift-version 5 -target "$(uname -m)-apple-macosx13.0")
xcrun swiftc "${flags[@]}" -O "$here/LauncherCore.swift" "$here/Launcher.swift" -o "$bundle/Contents/MacOS/$name"
xcrun swiftc "${flags[@]}" "$here/Icon.swift" -o "$tmp/draw-icon"
"$tmp/draw-icon" "$tmp/AppIcon.iconset"
iconutil --convert icns -o "$resources/AppIcon.icns" "$tmp/AppIcon.iconset"
codesign --force --sign - --timestamp=none --options runtime "$bundle"
codesign --verify --deep --strict "$bundle"
if [[ -e "$out" ]]; then
  mv "$out" "$tmp/previous.app"
fi
mv "$bundle" "$out"
printf '%s\n' "$out"
