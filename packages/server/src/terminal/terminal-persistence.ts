import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { TerminalListItem } from "./terminal-manager.js";
import type { DaemonTerminalManager } from "./worker-terminal-manager.js";

/**
 * Terminals that survive the whole host or container going away, not only the daemon.
 *
 * The terminal worker keeps PTYs alive across daemon restarts, but it dies with its container, and
 * with it every terminal id and its history. This layer records each terminal's identity in
 * `$PASEO_HOME/terminals.json` and its rendered history in `terminal-history/<id>.ansi`. When the
 * daemon starts and a recorded terminal is not among the ones the worker still runs, it comes back
 * as a fresh shell under the same id, its saved history written into the emulator first. A live
 * worker's terminals are adopted as they are; nothing is recreated for them.
 *
 * Detaching (daemon restart that keeps terminals) keeps the records; closing terminals on purpose
 * ("restart and close terminals", killing a terminal) forgets them.
 * What matters: docs/fork/what-matters.md (Terminals).
 */

interface PersistedTerminal {
  id: string;
  name: string;
  cwd: string;
  workspaceId: string;
  title?: string;
}

interface PersistedTerminalFile {
  version: 1;
  terminals: PersistedTerminal[];
}

interface PersistenceLogger {
  warn(obj: unknown, msg?: string): void;
  info(obj: unknown, msg?: string): void;
}

export interface TerminalPersistenceOptions {
  /** `$PASEO_HOME/terminals.json`; histories go to `terminal-history/` next to it. */
  path: string;
  logger?: PersistenceLogger;
}

const HISTORY_SCROLLBACK_LINES = 1000;
const HISTORY_IDLE_SAVE_MS = 2000;
const HISTORY_MAX_WAIT_MS = 10000;
const HISTORY_FLUSH_TIMEOUT_MS = 1500;
// Undo what an interrupted full-screen program (htop, vim) leaves behind: alt screen, mouse
// reporting, bracketed paste, application keys, hidden cursor. Not RIS: that would wipe the
// restored scrollback. `?47l` rather than `?1049l`: the latter also restores the saved cursor
// (top-left by default), and the new shell would overwrite the history.
const TERMINAL_MODE_RESET =
  "\u001b[?47l\u001b[?1000l\u001b[?1002l\u001b[?1003l\u001b[?1006l\u001b[?2004l\u001b[?1l\u001b>\u001b[0m\u001b[?25h\u001b[?7h";
const ESC = "\u001b";
const CSI_TAIL = /^\[[0-9;?]*[A-Za-z]$/;

function stripTrailingControlSequences(text: string): string {
  let end = text.length;
  for (;;) {
    const start = text.lastIndexOf(ESC, end - 1);
    if (start < 0 || !CSI_TAIL.test(text.slice(start + 1, end))) return text.slice(0, end);
    end = start;
  }
}
const RESTORED_MARKER = `${TERMINAL_MODE_RESET}\r\n\u001b[2m── restored after restart ──\u001b[0m\r\n`;

async function readPersistedTerminals(path: string): Promise<PersistedTerminal[]> {
  let raw: string;
  try {
    raw = await readFile(path, "utf8");
  } catch {
    return [];
  }
  try {
    const parsed = JSON.parse(raw) as Partial<PersistedTerminalFile>;
    if (parsed.version !== 1 || !Array.isArray(parsed.terminals)) return [];
    return parsed.terminals.filter(
      (entry): entry is PersistedTerminal =>
        typeof entry?.id === "string" &&
        typeof entry.name === "string" &&
        typeof entry.cwd === "string" &&
        typeof entry.workspaceId === "string",
    );
  } catch {
    return [];
  }
}

async function writeAtomic(path: string, contents: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  await writeFile(tmp, contents);
  await rename(tmp, path);
}

function toPersisted(item: TerminalListItem): PersistedTerminal {
  return {
    id: item.id,
    name: item.name,
    cwd: item.cwd,
    workspaceId: item.workspaceId,
    ...(item.title ? { title: item.title } : {}),
  };
}

function historyPathFor(terminalsPath: string, id: string): string {
  return join(dirname(terminalsPath), "terminal-history", `${id}.ansi`);
}

async function readHistory(terminalsPath: string, id: string): Promise<string | undefined> {
  try {
    const raw = await readFile(historyPathFor(terminalsPath, id), "utf8");
    // The serialized screen ends by putting the cursor back where it was (an absolute position);
    // replayed into a fresh shell that would make its output overwrite the history. Drop the
    // trailing control sequences so the new shell starts right below the old output.
    const history = stripTrailingControlSequences(raw);
    return history ? history + RESTORED_MARKER : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Drops every recorded terminal and its history, for a close the daemon could not run itself
 * (the supervisor force-killed it during "restart and close terminals").
 */
export async function forgetPersistedTerminals(paseoHome: string): Promise<void> {
  const path = join(paseoHome, TERMINALS_FILE);
  await rm(path, { force: true });
  await rm(join(dirname(path), "terminal-history"), { recursive: true, force: true });
}

export const TERMINALS_FILE = "terminals.json";

export interface PersistedTerminalManager extends DaemonTerminalManager {
  /** Restores recorded terminals once the worker launch has been requested. */
  restorePersistedTerminals(): Promise<void>;
}

export function withTerminalPersistence(
  inner: DaemonTerminalManager,
  options: TerminalPersistenceOptions,
): PersistedTerminalManager {
  const { path, logger } = options;
  const entries = new Map<string, PersistedTerminal>();
  const watched = new Map<string, () => void>();
  const dirty = new Set<string>();
  const idleTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const maxWaitTimers = new Map<string, ReturnType<typeof setTimeout>>();
  let frozen = true;

  // Writes are chained so an older snapshot never lands after a newer one.
  let saving: Promise<void> = Promise.resolve();
  function save(): Promise<void> {
    const file: PersistedTerminalFile = { version: 1, terminals: Array.from(entries.values()) };
    saving = saving
      .then(() => writeAtomic(path, JSON.stringify(file, null, 2)))
      .catch((error: unknown) => logger?.warn({ err: error }, "Failed to persist terminals"));
    return saving;
  }

  async function saveHistory(id: string): Promise<void> {
    dirty.delete(id);
    try {
      const chunks: Uint8Array[] = [];
      let preamble = "";
      const metadata = await inner.replayTerminal(
        id,
        { scrollbackLines: HISTORY_SCROLLBACK_LINES },
        (event) => {
          if (event.type === "begin") preamble = event.metadata.replayPreamble;
          if (event.type === "data") chunks.push(event.data);
        },
      );
      if (!metadata) return;
      const body = Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString("utf8");
      await writeAtomic(historyPathFor(path, id), preamble + body);
    } catch (error) {
      logger?.warn({ err: error, terminalId: id }, "Failed to persist terminal history");
    }
  }

  function clearHistoryTimers(id: string): void {
    clearTimeout(idleTimers.get(id));
    clearTimeout(maxWaitTimers.get(id));
    idleTimers.delete(id);
    maxWaitTimers.delete(id);
  }

  function runScheduledHistorySave(id: string): void {
    clearHistoryTimers(id);
    if (!frozen && dirty.has(id)) void saveHistory(id);
  }

  // Save after output settles, but at least every HISTORY_MAX_WAIT_MS while it keeps coming.
  function markHistoryDirty(id: string): void {
    dirty.add(id);
    clearTimeout(idleTimers.get(id));
    idleTimers.set(
      id,
      setTimeout(() => runScheduledHistorySave(id), HISTORY_IDLE_SAVE_MS),
    );
    if (!maxWaitTimers.has(id)) {
      maxWaitTimers.set(
        id,
        setTimeout(() => runScheduledHistorySave(id), HISTORY_MAX_WAIT_MS),
      );
    }
  }

  function watchHistory(id: string): void {
    if (watched.has(id)) return;
    const session = inner.getTerminal(id);
    if (!session) return;
    const unsubscribe = session.subscribe((message) => {
      if (message.type === "output") markHistoryDirty(id);
    });
    watched.set(id, unsubscribe);
    markHistoryDirty(id);
  }

  function forget(id: string): void {
    entries.delete(id);
    watched.get(id)?.();
    watched.delete(id);
    dirty.delete(id);
    clearHistoryTimers(id);
    void rm(historyPathFor(path, id), { force: true }).catch(() => undefined);
  }

  async function flushHistories(): Promise<void> {
    const ids = Array.from(dirty);
    await Promise.race([
      Promise.all(ids.map((id) => saveHistory(id))),
      new Promise((resolve) => setTimeout(resolve, HISTORY_FLUSH_TIMEOUT_MS)),
    ]);
  }

  function stopWatching(): void {
    frozen = true;
    for (const id of Array.from(idleTimers.keys())) clearHistoryTimers(id);
  }

  inner.subscribeTerminalsChanged((event) => {
    if (frozen) return;
    for (const [id, entry] of Array.from(entries)) {
      if (entry.cwd === event.cwd && !event.terminals.some((item) => item.id === id)) forget(id);
    }
    for (const item of event.terminals) {
      entries.set(item.id, toPersisted(item));
      watchHistory(item.id);
    }
    save();
  });

  // startWorkerTerminalManager has already adopted what a live worker still runs; recreate only
  // the recorded terminals it does not have.
  let restored: Promise<void> | null = null;
  function ensureRestored(): Promise<void> {
    restored ??= (async () => {
      const recorded = await readPersistedTerminals(path);
      let recreated = 0;
      for (const entry of recorded) {
        if (inner.getTerminal(entry.id)) {
          entries.set(entry.id, entry);
          watchHistory(entry.id);
          continue;
        }
        const history = await readHistory(path, entry.id);
        try {
          await inner.createTerminal({
            id: entry.id,
            cwd: entry.cwd,
            workspaceId: entry.workspaceId,
            name: entry.name,
            ...(entry.title ? { title: entry.title } : {}),
            ...(history ? { initialOutput: history } : {}),
          });
          entries.set(entry.id, entry);
          recreated += 1;
        } catch (error) {
          logger?.warn({ err: error, terminalId: entry.id }, "Failed to restore terminal");
        }
      }
      frozen = false;
      for (const id of entries.keys()) watchHistory(id);
      await save();
      if (recreated > 0) {
        logger?.info({ recreated, recorded: recorded.length }, "Restored terminals after restart");
      }
    })();
    return restored;
  }

  return {
    ...inner,
    restorePersistedTerminals: ensureRestored,
    async getTerminals(cwd, queryOptions) {
      await ensureRestored();
      return inner.getTerminals(cwd, queryOptions);
    },
    async createTerminal(createOptions) {
      await ensureRestored();
      return inner.createTerminal(createOptions);
    },
    async detach(detachOptions) {
      // A restart that keeps terminals: keep the records and land pending histories first.
      await flushHistories();
      stopWatching();
      return inner.detach(detachOptions);
    },
    async closeTerminals() {
      // Closing terminals on purpose: nothing should come back.
      stopWatching();
      for (const id of Array.from(entries.keys())) forget(id);
      await save();
      return inner.closeTerminals();
    },
  };
}
