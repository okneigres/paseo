import { afterEach, describe, expect, it } from "vitest";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { isPlatform } from "../test-utils/platform.js";
import { createTerminalManager, type TerminalManager } from "./terminal-manager.js";
import { withTerminalPersistence } from "./terminal-persistence.js";
import type { DaemonTerminalManager } from "./worker-terminal-manager.js";

async function waitForCondition(predicate: () => boolean, timeoutMs: number): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for condition`);
}

// The in-process manager stands in for a terminal worker: a fresh one is a worker that died with
// its container and came back empty.
function asDaemonManager(manager: TerminalManager): DaemonTerminalManager {
  return {
    ...manager,
    async adoptTerminals() {
      return 0;
    },
    async closeTerminals() {
      manager.killAll();
    },
    async detach() {},
  };
}

async function replayText(manager: TerminalManager, id: string): Promise<string> {
  const chunks: Uint8Array[] = [];
  await manager.replayTerminal(id, { scrollbackLines: 1000 }, (event) => {
    if (event.type === "data") chunks.push(event.data);
  });
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString("utf8");
}

const managers: TerminalManager[] = [];
const dirs: string[] = [];

afterEach(() => {
  for (const manager of managers.splice(0)) manager.killAll();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe.skipIf(isPlatform("win32"))("terminal persistence", () => {
  it("brings a terminal back under the same id with its history after the worker is gone", async () => {
    const home = mkdtempSync(join(tmpdir(), "paseo-terminal-persistence-"));
    dirs.push(home);
    const path = join(home, "terminals.json");
    const cwd = realpathSync(tmpdir());

    const first = createTerminalManager();
    managers.push(first);
    const before = withTerminalPersistence(asDaemonManager(first), { path });
    const created = await before.createTerminal({ cwd, workspaceId: "ws-1", name: "build" });
    created.send({ type: "input", data: "echo persisted-marker-$((40+2))\r" });
    await waitForCondition(() => {
      const file = join(home, "terminal-history", `${created.id}.ansi`);
      return existsSync(file) && readFileSync(file, "utf8").includes("persisted-marker-42");
    }, 15000);

    // The container dies: no detach, no close, no events — the files on disk stay as they were.
    // (Killing the in-process shells reports them gone, so put the files back afterwards.)
    const historyFile = join(home, "terminal-history", `${created.id}.ansi`);
    const savedRecords = readFileSync(path, "utf8");
    const savedHistory = readFileSync(historyFile, "utf8");
    first.killAll();
    await new Promise((resolve) => setTimeout(resolve, 100));
    writeFileSync(path, savedRecords);
    writeFileSync(historyFile, savedHistory);
    const second = createTerminalManager();
    managers.push(second);
    const after = withTerminalPersistence(asDaemonManager(second), { path });

    const terminals = await after.getTerminals(cwd);
    const restored = terminals.find((terminal) => terminal.id === created.id);
    expect(restored?.name).toBe("build");
    expect(restored?.workspaceId).toBe("ws-1");
    const text = await replayText(second, created.id);
    expect(text).toContain("persisted-marker-42");
    expect(text).toContain("restored after restart");
  });

  it("forgets terminals that were closed on purpose", async () => {
    const home = mkdtempSync(join(tmpdir(), "paseo-terminal-persistence-"));
    dirs.push(home);
    const path = join(home, "terminals.json");
    const cwd = realpathSync(tmpdir());

    const first = createTerminalManager();
    managers.push(first);
    const before = withTerminalPersistence(asDaemonManager(first), { path });
    const created = await before.createTerminal({ cwd, workspaceId: "ws-1" });
    await waitForCondition(
      () => existsSync(path) && readFileSync(path, "utf8").includes(created.id),
      5000,
    );
    await before.closeTerminals();

    const second = createTerminalManager();
    managers.push(second);
    const after = withTerminalPersistence(asDaemonManager(second), { path });
    const terminals = await after.getTerminals(cwd);
    expect(terminals.some((terminal) => terminal.id === created.id)).toBe(false);
  });
});
