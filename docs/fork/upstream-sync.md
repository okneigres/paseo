# Fork: daily upstream sync

The fork branch `sidebar-project-headers` merges `origin/main` (upstream) every day at 07:00 UTC.
A Paseo schedule runs it: "paseo fork: daily upstream sync" (id `a56a26a4`, Claude, cwd this
checkout, local isolation, run agents kept). The schedule's prompt holds the step list; edit it
there with `paseo schedule` / the Schedules screen, not here.

What the run must keep in mind:

- Merge, never rebase. Resolve conflicts keeping both sides.
- [what-matters.md](what-matters.md) is the contract: every property listed there must still hold
  after the merge. When upstream changes the code a property lives in, merge — take upstream's code
  and port the fork's mechanism onto it so the property keeps holding. Only if that is impossible:
  `git merge --abort`, report the conflict and options to os, and stop. Earlier merges picked one
  side and lost terminal persistence (`35cf66fd8`) and the add-project page flow (`6477dcf25`); the
  browser host routing went the other way and was restored in `6da3ffbf5`.
- New upstream session message types break `packages/filter/src/rules.ts` on purpose; each gets a
  rule before the merge is committed ([workspace-map-and-filter.md](workspace-map-and-filter.md)).
- npm install prunes some patched packages; reinstall them from package-lock and re-run
  `scripts/postinstall-patches.mjs`.
- Every finished change is committed and pushed to `fork`.

## Running the fork

On mac64 the daemon (`~/.paseo`, `127.0.0.1:6767`) runs from this checkout's source in the Paseo
terminal "paseo daemon (fork)" (`npm run dev:server:raw` with `PASEO_HOME`/`PASEO_LISTEN` set), and
the desktop app runs with `CI=1 npm run dev:desktop` in "Terminal 1". A Paseo heartbeat
("paseo fork: daily daemon + desktop restart", id `b0b08c14`, 07:40 UTC) rebuilds after the sync,
restarts the daemon with the fork CLI (`daemon restart`, terminals survive) and restarts the desktop
app. Use the fork CLI (`npx tsx packages/cli/src/index.js ... --home ~/.paseo`), not the older
global `paseo`.
