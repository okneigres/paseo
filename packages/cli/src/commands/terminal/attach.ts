import type { Command } from "commander";
import type { DaemonTarget } from "../../utils/daemon-target.js";
import { connectToDaemon, resolveClientPaseoHome } from "../../utils/client.js";
import { connectTerminalClient, resolveTerminalId } from "./shared.js";

/**
 * Fork: `paseo terminal attach <id>` — an interactive session on a Paseo terminal, like
 * `tmux attach`. The current screen is drawn first, then output streams live and keystrokes go to
 * the terminal; the window size follows this console. Ctrl-] detaches; the terminal keeps running.
 *
 * `--local` skips the daemon and talks to the local terminal worker over its socket as an observer
 * (the daemon stays its controller). Needs a worker started by a fork daemon with observers.
 */

export interface TerminalAttachOptions {
  local?: boolean;
  daemonTarget: DaemonTarget;
}

const DETACH_BYTE = 0x1d; // Ctrl-]

interface AttachSession {
  write(data: string): void;
  resize(rows: number, cols: number): void;
  close(): Promise<void> | void;
}

export async function runAttachCommand(
  terminalId: string,
  options: TerminalAttachOptions,
  _command: Command,
): Promise<void> {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    process.stderr.write("paseo terminal attach needs an interactive terminal\n");
    process.exit(1);
  }
  let finished = false;
  let session: AttachSession | null = null;
  const finish = async (code: number, message?: string) => {
    if (finished) return;
    finished = true;
    process.stdin.setRawMode(false);
    process.stdin.pause();
    await session?.close();
    process.stdout.write(`\r\n${message ?? "[detached]"}\r\n`);
    process.exit(code);
  };
  const output = {
    onReplay: (data: string) => process.stdout.write(`\u001b[2J\u001b[H${data}`),
    onOutput: (data: string | Uint8Array) => process.stdout.write(data),
    onExit: () => void finish(0, "[terminal exited]"),
    onClose: () => void finish(0, "[connection closed]"),
  };

  try {
    session = options.local
      ? await attachLocal(terminalId, options.daemonTarget, output)
      : await attachThroughDaemon(terminalId, options.daemonTarget, output);
  } catch (error) {
    process.stderr.write(`${describeAttachError(error)}\n`);
    process.exit(1);
  }

  const resize = () => session?.resize(process.stdout.rows, process.stdout.columns);
  resize();
  process.stdout.on("resize", resize);
  process.stdin.setRawMode(true);
  process.stdin.resume();
  process.stdin.on("data", (chunk: Buffer) => {
    if (chunk.includes(DETACH_BYTE)) {
      void finish(0);
      return;
    }
    session?.write(chunk.toString("utf8"));
  });
  process.stderr.write(
    `[attached to ${terminalId}${options.local ? " (local)" : ""} — Ctrl-] detaches]\r\n`,
  );
}

// The daemon connection helpers throw plain CommandError objects ({ code, message, details }),
// not Error instances.
function describeAttachError(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object" && "message" in error) {
    const details = "details" in error && error.details ? `\n${String(error.details)}` : "";
    return `${String(error.message)}${details}`;
  }
  return String(error);
}

interface AttachOutput {
  onReplay(data: string): void;
  onOutput(data: string | Uint8Array): void;
  onExit(): void;
  onClose(): void;
}

async function attachLocal(
  terminalId: string,
  target: DaemonTarget,
  output: AttachOutput,
): Promise<AttachSession> {
  const { attachLocalTerminal } = await import("@getpaseo/server/terminal-attach");
  const attachment = await attachLocalTerminal({
    paseoHome: resolveClientPaseoHome(target),
    terminalId,
    onReplay: output.onReplay,
    onOutput: output.onOutput,
    onExit: output.onExit,
    onClose: output.onClose,
  });
  return attachment;
}

async function attachThroughDaemon(
  terminalId: string,
  target: DaemonTarget,
  output: AttachOutput,
): Promise<AttachSession> {
  const lookup = await connectTerminalClient(target);
  const resolvedId = await resolveTerminalId(lookup.client, terminalId).finally(() =>
    lookup.close().catch(() => {}),
  );
  if (!resolvedId) {
    throw new Error(`No terminal found matching: ${terminalId}`);
  }
  const daemon = await connectToDaemon({ target });
  const decoder = new TextDecoder();
  const observation = daemon.observeTerminal(resolvedId, (event) => {
    if (event.type === "output") output.onOutput(event.data);
    else if (event.replay.type === "begin") output.onReplay("");
    else if (event.replay.type === "data")
      output.onOutput(decoder.decode(event.replay.data, { stream: true }));
  });
  observation.subscribe({
    snapshot: (payload) => {
      if (payload.error) {
        process.stderr.write(`${payload.error}\n`);
        output.onClose();
      }
    },
    update: (message) => {
      if (message.type === "terminal_stream_exit") output.onExit();
    },
  });
  await observation.ready;
  return {
    write: (data) => daemon.sendTerminalInput(resolvedId, { type: "input", data }),
    resize: (rows, cols) =>
      daemon.sendTerminalInput(resolvedId, { type: "resize", rows, cols, intent: "claim" }),
    close: async () => {
      await observation.release().catch(() => {});
      await daemon.close().catch(() => {});
    },
  };
}
