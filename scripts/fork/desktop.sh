#!/usr/bin/env bash
# Runs the fork's desktop app (Electron + Metro) in the foreground of this terminal.
# Meant for the Paseo terminal "paseo desktop (fork)". Restart: Ctrl-C, then run it again.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
source "$ROOT/scripts/fork/clean-env.sh"
cd "$ROOT"

# The app keeps its settings per web origin, so it has to come back on the same Metro port.
export EXPO_PORT=8082
# Always non-interactive: Expo/Metro and the dev runner behave predictably under CI.
export CI=1
for _ in $(seq 1 20); do
  lsof -nP -iTCP:"$EXPO_PORT" -sTCP:LISTEN >/dev/null 2>&1 || break
  sleep 1
done
if lsof -nP -iTCP:"$EXPO_PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "[fork] port $EXPO_PORT is taken: another desktop run is still alive"
  exit 1
fi

mkdir -p .tmp

# `npm install --ignore-scripts` skips Electron's download, and `.dev/electron-dist` is a renamed
# copy of a specific Electron version (see packages/desktop/scripts/dev-runner.mjs). When upstream
# bumps Electron, fetch the binary and rebuild the copy so the app still shows up as Paseo.
want="$(node -p 'require("electron/package.json").version')"
copy=".dev/electron-dist/Electron.app"
have="$(/usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' "$copy/Contents/Info.plist" 2>/dev/null || true)"
if [ "$have" != "$want" ]; then
  echo "[fork] Electron $want (copy has ${have:-none}), rebuilding .dev/electron-dist"
  [ -x node_modules/electron/dist/Electron.app/Contents/MacOS/Electron ] || node node_modules/electron/install.js || exit 1
  mkdir -p .dev/electron-dist && rm -rf "$copy.new" && cp -R node_modules/electron/dist/Electron.app "$copy.new" || exit 1
  /usr/libexec/PlistBuddy -c "Set CFBundleName Paseo" -c "Set CFBundleDisplayName Paseo" \
    -c "Set CFBundleIdentifier sh.paseo.desktop.dev" "$copy.new/Contents/Info.plist" || exit 1
  codesign --force --deep -s - "$copy.new" || exit 1
  rm -rf "$copy" && mv "$copy.new" "$copy"
fi

npm run dev:desktop 2>&1 | tee -i .tmp/dev-desktop.log
exit "${PIPESTATUS[0]}"
