# Running the fork on os's Mac

The daemon and the desktop app run in two Paseo terminals, so they can be seen and restarted from
Paseo itself.

| What                                   | Paseo terminal         | Start                     | Restart                                                                  |
| -------------------------------------- | ---------------------- | ------------------------- | ------------------------------------------------------------------------ |
| Daemon (`~/.paseo`, `127.0.0.1:6767`)  | `paseo daemon (fork)`  | `scripts/fork/daemon.sh`  | `npx tsx packages/cli/src/index.js daemon restart --home "$HOME/.paseo"` |
| Desktop app (Electron + Metro on 8082) | `paseo desktop (fork)` | `scripts/fork/desktop.sh` | Ctrl-C in the terminal, then the start command                           |

- Do not restart the daemon with Ctrl-C. Only the `daemon restart` command and `daemon.sh` ask it to
  keep the terminals running.
- A daemon restart ends every agent process, including the agent that asked for it. An agent that
  restarts the daemon first schedules a one-off heartbeat to wake itself up and check the result.
- The desktop app must come back on port 8082: its settings are stored per web origin.
- Always launch the desktop with `CI=1`; `scripts/fork/desktop.sh` exports it.
