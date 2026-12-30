#!/bin/bash
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd -P)"
tmp="$(mktemp -d "${TMPDIR:-/tmp}/codex-inline-check.XXXXXXXX")"
trap 'rm -rf "$tmp"' EXIT
flags=(-swift-version 5 -target "$(uname -m)-apple-macosx13.0" -warnings-as-errors)
/usr/bin/xcrun swiftc "${flags[@]}" -typecheck "$here/LauncherCore.swift" "$here/Launcher.swift"
/usr/bin/xcrun swiftc "${flags[@]}" "$here/LauncherCore.swift" "$here/Checks.swift" -o "$tmp/check"
NODE_OPTIONS=not-inherited "$tmp/check" "$tmp" "$@"
