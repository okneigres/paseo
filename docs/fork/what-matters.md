# What matters to os

The properties os relies on in this fork, written as checkable statements. This is the contract
for every upstream merge and every refactor:

- When upstream changes an area that one of these properties lives in, **merge**: take upstream's
  new code and make it keep the property (port the fork's mechanism onto the new code). Do not
  pick one side, and do not drop a property because upstream "has its own way" of doing something
  nearby.
- Only when a property cannot be kept on top of upstream's change, stop and ask os, with the
  conflict and concrete options. Never decide that os no longer needs a property.
- Every new feature built for os adds its property here. os edits this list; agents propose.

Status: `holds` — code present and spot-checked; `broken` — currently not true; `unchecked` — not
verified since the last merges. "Where" points to the commits that built it.

## Workspaces and sidebar

| Property                                                                                                                                                                                                                    | Where                                                           | Status    |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | --------- |
| The sidebar can switch to a 2D map: separators are sections, projects a tag cloud with status and mark dots, a project's workspaces with hosts open in the right column, a project click opens its running/marked workspace | `d1dc349b6`                                                     | holds     |
| The 2D map extends past the sidebar and the left edge zone (1/4 → 1/8 of the width, one-way, no animation) reveals it; projects drag between sections; sections snap to a grid; workspaces rename from the map              | `d1dc349b6`, `b5f7d61d1`                                        | holds     |
| Named separators group projects in the list, and the stored project order never jumps (new projects on top, key changes and duplicate host keys keep positions)                                                             | `f347a8288`, `61293742f`, `b6fc07e39`, `9d288a1be`              | unchecked |
| A project is one row per directory: the naming remote wins over origin, a remote-less project is its full path, a path-only checkout groups with its remote identity                                                        | `a5b870e41`, `323fa9438`, `77088c912`, `99632664d`              | unchecked |
| Workspace rows show the host in small text and the project ahead of the title; search hits are yellow; the selected row outranks hover and search tints                                                                     | `de60fef35`, `c67afab87`, `d987a83b0`, `2aa3a0096`, `88ae5a8df` | unchecked |
| A project can be marked as in focus, with its own status color                                                                                                                                                              | `abee55dec`, `e3ceab98e`                                        | holds     |
| A pinned find bar (Cmd/Ctrl+Shift+F) jumps to projects and workspaces; 70 workspaces show before "Show more"; the workspace in voice mode is marked                                                                         | `6172dd5b6`, `85109d89b`, `f0300c9a8`, `c13f9ae27`              | unchecked |
| New workspaces go to the end of their project; a project can be removed from the list keeping its files                                                                                                                     | `0d51c1380`, `2abd650a1`                                        | unchecked |

## Adding projects

| Property                                                                                                                                                                 | Where                                 | Status                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------- | ------------------------------------------------------------------------------ |
| The add-project dialog never uses `~`: paths are always full                                                                                                             | `61fea3f71`                           | holds                                                                          |
| Folders can be browsed with the mouse from the filesystem root, page by page                                                                                             | `9abbefc0b`, `73e88c640`, `1e673825c` | broken — upstream's tabbed flow replaced it in merge `6477dcf25`; os to decide |
| Adding a project explains why it failed; a directory whose repository cannot be read still gets added; missing git objects are fetched from the checkout's remotes first | `aa1545c18`, `53f08dd12`, `eb2e036f0` | unchecked                                                                      |

## Terminals

| Property                                                                                                                                                                                                 | Where                                                      | Status                                                                                                                  |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Terminals keep running when the daemon restarts, crashes or updates                                                                                                                                      | upstream terminal worker (#7644)                           | holds (e2e 11/11, 2026-12-03)                                                                                           |
| After the whole host or container restarts, every terminal comes back under the same id with its name, cwd and history; a full-screen program interrupted by the restart does not leave the shell broken | `4f52e9fa9`, `28024ec4e`, `c19b524a0`, restored 2026-12-03 | holds — restored on top of the terminal worker (`terminal-persistence.ts`); e2e "a host crash brings the terminal back" |

## Browser

| Property                                                                                                                                                                                 | Where                                                           | Status                                                                                                          |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Tabs of a remote workspace browse from the daemon's host (relay included): `localhost` there works; each tab can switch to local; tabs agents open behave the same                       | upstream #10944, restored in `6da3ffbf5`                        | holds — upstream #11561 also routes tabs through routed hosts                                                   |
| Tabs start on a fresh profile, look like plain Chromium to sites (no app token, no automation flag), start blank; a fixed device frame is fitted into the pane; a tab's id can be copied | `8e149396f`, `4863537e3`, `d2df176d0`, `592f4d788`, `d79c24bb3` | holds — fresh partition moved into `browser-partition.ts` with upstream's browser profiles (#10357), 2026-12-03 |
| Pages in the Paseo browser can use the microphone (audio only; camera and other device permissions stay denied)                                                                          | `features/session-permissions.ts`, 2026-12-05                   | holds (unit test)                                                                                               |
| The window shift of the edge zones moves the browser with it                                                                                                                             | `d1dc349b6`                                                     | holds                                                                                                           |

## Notifications

| Property                                                                                                                                     | Where                                                                    | Status                                                                                   |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| Agent-attention notifications — including "agent finished" — arrive by default with sound                                                    | upstream #10888 defaults, fork default restored 2026-12-04 (`a6669eca8`) | holds                                                                                    |
| A notification arrives even while the app is in front with that agent open, on the client the user is on (daemon side: no focus suppression) | `6f4cae254` (client), `236c73e0d` (daemon)                               | holds — mac64 runs the fork's daemon (from source, Paseo terminal "paseo daemon (fork)") |
| Opening an agent or terminal dismisses its system notification                                                                               | `73004873a`                                                              | holds                                                                                    |
| Subagents never raise system notifications                                                                                                   | `6ec3d8718`, lost in merge `8aefcbabd`, restored 2026-12-05              | holds                                                                                    |

## Composer and voice

| Property                                                                                                                                                       | Where                                                                                     | Status                                                                                                                                                   |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every message that leaves (send, queue drain) carries the chosen speaker prefix; commands do not                                                               | `a29d896fd`, `9e384a8ad`, `802606d21`, `55cad9723`, `96fcb1440`                           | holds — the queue lives on the daemon now (#11424): the prefix goes on at enqueue and comes off when a queued message is pulled back to edit, 2026-12-03 |
| The dictation button attaches a WAV recording instead of transcribing                                                                                          | `74f1cf666`                                                                               | holds                                                                                                                                                    |
| Voice mode never drops or cuts what was said, reads each turn with two models, answers typed messages aloud, has Russian local STT (GigaAM v2) and TTS (Piper) | `fd706309e`, `725687ab7`, `7e19940d7`, `a330ece23`, `48915984b`, `8eac39601`, `894074710` | holds (dual STT, GigaAM, Piper present)                                                                                                                  |
| The agent form is remembered per workspace; an upload whose connection dropped is retried                                                                      | `e0803da4e`, `e65899fd0`                                                                  | unchecked                                                                                                                                                |

## Waiting

| Property                                                                                                                                                                                            | Where                | Status |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- | ------ |
| While an agent works, a one-button runner game shows above the composer (click or Space when focused); it pauses and hides when the agent finishes and resumes where it was; the best score is kept | `composer/wait-game` | holds  |

## Files, models, layout, other

| Property                                                                                                                                                         | Where                                                           | Status                                                                        |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Markdown/text files read in a prose font at a size set from the file pane bar; boxes toggle; notes open in the editor                                            | `d3ac78bd5`, `4a428ca2d`, `d6622fc5c`, `610157c1d`, `c56bb5084` | unchecked                                                                     |
| The model selector opens on the selected model                                                                                                                   | `fb6a68b76` and fixes                                           | unchecked                                                                     |
| OMP offers "off" as a thinking level for every model                                                                                                             | `a9c9053a7`                                                     | unchecked                                                                     |
| A workspace opens with the Explorer docked on Files at its narrowest width; new workspaces start tiled with a quarter-height browser; one header above the split | `3ab7653af`, `4a4a103e9`, `92cfd6fb3`, `11e848669`, `4e98a4685` | holds — the quarter-height browser uses upstream's `newPaneShare`, 2026-12-03 |
| The big-goals extension runs inside the app window                                                                                                               | `3426def73`, `d8f41dcfd`                                        | holds                                                                         |
| Downloads fall back to reading the file over the connection                                                                                                      | `88180bc20`                                                     | unchecked                                                                     |
| Conversation turns stay distinct and history stable (#7990 kept)                                                                                                 | `c669ab5af`                                                     | holds — upstream re-landed #7990 (`b12eefb28`) and extends it                 |
| paseo-filter gives scoped pairing links (projects/providers/models)                                                                                              | `ad395346a`                                                     | holds                                                                         |
