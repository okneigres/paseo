# Fork plans: 2D workspace map and paseo-filter

Agreed with os on 2026-11-28. Nothing here is implemented yet.

## 1. 2D workspace map

Problem: one project can have many workspaces (worktrees, branches), and a single vertical list
makes the right one hard to find.

- Projects are laid out on a plane, not in one list.
- The map replaces the current workspace list. A button in the header switches between the list and
  the 2D view.
- The map scrolls only vertically, by the wheel. There is no zoom and no horizontal scrolling.
  Dragging a project moves it to another category.
- Clicking a project opens a block in the column to the right of all sections, joined to the project
  name by an arrow. The block lists the project's workspaces with their hosts. The sections stay
  visible.
- Each project shows the statuses of its workspaces: activity, importance, finished, error. No
  workspace counts.
- Search highlights matching projects in yellow. It is the main way to find a workspace after the
  category.
- The Explorer (file tree) stays where it is. The right zone only brings the window back from the
  open map.
- os places things by hand (drag), and positions persist. You find things by remembering where they
  are, not by automatic sorting. In the prototype only categories are draggable, and they snap to the 24px grid. Project order
  inside a category starts from the sidebar order.
- Projects are grouped by the sidebar separators (categories). Projects without a category form a
  separate category at the top. Inside a category, projects are shown as a tag cloud for now.
- How the map opens: the page content shifts with `transform: translateX`, with no animation and
  no inertia. Each side has an active zone between 1/4 and 1/8 of the width, measured from that
  edge. Moving toward the edge inside the zone pushes the content: left zone to the right, right
  zone to the left. Crossing the whole zone takes the content from wherever it is to that side fully
  shown, so each zone always reveals its own side. Moving back toward the middle inside a zone moves
  nothing, and the middle and the outer strips never move anything.
- Prototype: `me/prototypes/workspace-map.html` (standalone HTML, not part of the app).
- In the app (step 1, no zones yet): `packages/app/src/components/sidebar/sidebar-workspace-map.tsx`,
  switched by the "2D / List" button in the Workspaces header (`stores/sidebar-view-mode-store.ts`).
  Statuses: activity = `running`, importance = `needs_input`, finished = `attention`, error =
  `failed`, and a marked project gets the mark dot. Step 2, zones: the left zone reveals the rest of the
  map (`components/edge-push-stage.tsx`), and the right zone only pushes the window back. The
  Explorer stays docked in the window.

## 2. paseo-filter

A separate process that gives out extra pairing links with limited visibility.

- Consumers: other people os shares access with, and os's own devices or bots that should not see
  everything.
- Location: new package `packages/filter` in this fork. It reads the protocol types directly, so the
  checks below run on every upstream merge.
- Topology: the filter does not require a local daemon and can run on any machine.
  - Toward the daemon it is an ordinary client, connected through the daemon's pairing link.
  - Toward consumers it acts as a daemon: its own `serverId` and key, and its own pairing links.
  - Pairing links are end-to-end encrypted through the relay
    (`packages/protocol/src/connection-offer.ts`), so a transparent man-in-the-middle proxy is not
    possible. The filter decrypts and re-encrypts traffic.
- One filter serves several pairing links, each with its own rules.
- Rules live in a YAML config file on the filter's machine. Changes apply after a restart of the
  filter.
- One filter serves one daemon in the first version.
- Commands:
  - `filter create` writes the config with an example and lists every project (by full path) and
    provider the daemon has in an `example` section. `*` in a rule means everything available.
  - `filter add` creates a new pairing link (its own key and `serverId`) and appends an entry to the
    config. There can be any number of entries.
  - `filter serve` serves all links.
  - Run: `npm run filter -- -c <config> <command>`.
- Implementation (v1): `packages/filter`. `src/rules.ts` is the exhaustive table, generated once
  from the daemon's permission table. `src/policy.ts` scopes `scope` messages by absolute paths,
  `provider` / `model` fields and remembered ids. `src/serve.ts` bridges each consumer to its own
  daemon connection. The daemon side pieces come from `@getpaseo/server/relay-ingress`.
- Known gap: a refused request is dropped without a reply, so the consumer waits until its
  timeout.
- Restriction means hide and deny:
  - lists of projects, workspaces, agents, providers and models are filtered before they reach the
    consumer;
  - requests that name a disallowed project, provider or model are rejected, even when the consumer
    knows the id;
  - events of disallowed agents are not forwarded.
- Terminals and direct file access inside allowed projects stay available. The restriction is
  therefore soft: a terminal can step outside the project or run another provider's CLI.
- New upstream message types: the agent that merges upstream classifies them. The filter's rule
  table is typed exhaustively over all protocol message types, in the same way as
  `packages/server/src/server/authorization/operation-permissions.ts`
  (`satisfies Record<InboundOperation, …>`). A new unclassified type breaks typecheck, so the merge
  cannot be committed until the type has a rule.
- The existing per-session permissions (`workspace.read`, `workspace.write`, `daemon.manage`, …) can
  serve as a coarse first layer. Object-level scoping (by project, provider and model) is new and
  belongs to the filter.
- Upstream already issues pairing invitations with selected permissions and plans workspace-scoped
  grants ([permissions.md](../permissions.md)). They have no scoping by provider or model, and they
  require changing the daemon. Check what upstream has shipped there before building the filter.
