#!/usr/bin/env bash
# Runs the fork's desktop app (Electron + Metro) in the foreground of this terminal.
# Meant for the Paseo terminal "paseo desktop (fork)". Restart: Ctrl-C, then run it again.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
source "$ROOT/scripts/fork/clean-env.sh"
cd "$ROOT"

# The app keeps its settings per web origin, so it has to come back on the same Metro port.
export EXPO_PORT=8082
for _ in $(seq 1 20); do
  lsof -nP -iTCP:"$EXPO_PORT" -sTCP:LISTEN >/dev/null 2>&1 || break
  sleep 1
done
if lsof -nP -iTCP:"$EXPO_PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "[fork] port $EXPO_PORT is taken: another desktop run is still alive"
  exit 1
fi

mkdir -p .tmp
npm run dev:desktop 2>&1 | tee -i .tmp/dev-desktop.log
exit "${PIPESTATUS[0]}"
