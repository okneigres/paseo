# Fork: daily upstream sync

The fork branch `sidebar-project-headers` merges `origin/main` (upstream) every day at 07:00 UTC.
A Paseo schedule runs it: "paseo fork: daily upstream sync" (id `a56a26a4`, Claude, cwd this
checkout, local isolation, run agents kept). The schedule's prompt holds the step list; edit it
there with `paseo schedule` / the Schedules screen, not here.

What the run must keep in mind:

- Merge, never rebase. Resolve conflicts keeping both sides.
- [features.md](features.md) is the contract: every fork feature listed there must survive the
  merge. If a conflict can only be resolved by removing or replacing one (even "in favour of
  upstream's equivalent"), do not decide: `git merge --abort`, report the conflict with the options
  to os and stop. Two merges did decide on their own and lost terminal persistence (`35cf66fd8`)
  and the add-project page flow (`6477dcf25`); the browser host routing went the other way and was
  restored in `6da3ffbf5`.
- New upstream session message types break `packages/filter/src/rules.ts` on purpose; each gets a
  rule before the merge is committed ([workspace-map-and-filter.md](workspace-map-and-filter.md)).
- npm install prunes some patched packages; reinstall them from package-lock and re-run
  `scripts/postinstall-patches.mjs`.
- Every finished change is committed and pushed to `fork`.
