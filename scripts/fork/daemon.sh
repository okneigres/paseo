#!/usr/bin/env bash
# Runs the fork's daemon for ~/.paseo on 127.0.0.1:6767 in the foreground of this terminal.
#
# Meant for the Paseo terminal "paseo daemon (fork)". A daemon that is already running is stopped
# first with its terminals kept: they live in the terminal worker, this one included, so the script
# goes on while the daemon is away and the new daemon takes them back.
#
# To restart a daemon already started this way, use `paseo daemon restart` from the fork's CLI.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
source "$ROOT/scripts/fork/clean-env.sh"
cd "$ROOT"
HOME_DIR="$HOME/.paseo"
PORT=6767

port_busy() { lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; }

if port_busy; then
  echo "[fork] stopping the running daemon, terminals stay"
  if ! npx tsx packages/cli/src/index.js daemon stop --home "$HOME_DIR" --keep-terminals --timeout 60; then
    port_busy && { echo "[fork] the running daemon did not stop, leaving it alone"; exit 1; }
  fi
  for _ in $(seq 1 60); do port_busy || break; sleep 1; done
  port_busy && { echo "[fork] port $PORT is still taken, giving up"; exit 1; }
fi

# With the daemon down nobody can reach this terminal, so a failed start is retried.
for attempt in 1 2 3; do
  echo "[fork] starting the daemon (attempt $attempt)"
  started=$SECONDS
  PASEO_HOME="$HOME_DIR" PASEO_LISTEN="127.0.0.1:$PORT" npm run dev:server:raw 2>&1 \
    | tee -i -a "$HOME_DIR/daemon-console.log"
  code=${PIPESTATUS[0]}
  [ "$code" -eq 0 ] && exit 0
  [ $((SECONDS - started)) -gt 120 ] && exit "$code"
  sleep 3
done
exit "$code"
