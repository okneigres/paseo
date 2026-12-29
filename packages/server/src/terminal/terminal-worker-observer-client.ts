import { connect } from "node:net";
import { attachFramedSocket, frameCodecForProtocolVersion } from "./terminal-worker-frames.js";
import type {
  TerminalWorkerObserverEvent,
  TerminalWorkerObserverHello,
  TerminalWorkerObserverRequest,
} from "./terminal-worker-protocol.js";
import { listTerminalWorkerRecords } from "./terminal-worker-record.js";

/**
 * Fork: attach to a terminal straight through the local terminal worker's socket, without the
 * daemon (`paseo terminal attach --local`). Connects as an observer, so the daemon stays the
 * worker's controller. Only workers that advertise observers in their record are used.
 */

export interface LocalTerminalAttachment {
  terminalId: string;
  write(data: string): void;
  resize(rows: number, cols: number): void;
  close(): void;
}

export interface AttachLocalTerminalOptions {
  paseoHome: string;
  /** Terminal id or a unique id prefix. */
  terminalId: string;
  onReplay(data: string): void;
  onOutput(data: string): void;
  onExit(exitCode: number | null): void;
  onClose(): void;
}

export class LocalTerminalAttachError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LocalTerminalAttachError";
  }
}

export async function attachLocalTerminal(
  options: AttachLocalTerminalOptions,
): Promise<LocalTerminalAttachment> {
  const records = (await listTerminalWorkerRecords(options.paseoHome)).flatMap((file) =>
    "record" in file && !file.record.closing ? [file.record] : [],
  );
  const matches = records.flatMap((record) =>
    record.terminals
      .filter((entry) => entry.id.startsWith(options.terminalId))
      .map((entry) => ({ record, terminalId: entry.id })),
  );
  if (matches.length === 0) {
    throw new LocalTerminalAttachError(
      `No local terminal matching ${options.terminalId} under ${options.paseoHome}`,
    );
  }
  if (matches.length > 1) {
    throw new LocalTerminalAttachError(`Terminal id ${options.terminalId} is ambiguous`);
  }
  const { record, terminalId } = matches[0]!;
  if (record.observers !== 1) {
    throw new LocalTerminalAttachError(
      "This terminal's worker was started by a Paseo without local attach. A daemon restart keeps that worker; local attach works for terminals of a newer worker (after all of its terminals close, or a restart that closes terminals). Attach without --local meanwhile.",
    );
  }

  const socket = connect(record.socketPath);
  await new Promise<void>((resolve, reject) => {
    socket.once("connect", resolve);
    socket.once("error", reject);
  });
  let acknowledged = false;
  const framed = attachFramedSocket(
    socket,
    (raw) => {
      if (!acknowledged) {
        acknowledged = (raw as { type?: string }).type === "helloAck";
        if (acknowledged) {
          const observe: TerminalWorkerObserverRequest = { type: "observe", terminalId };
          framed.send(observe);
        }
        return;
      }
      const event = raw as TerminalWorkerObserverEvent;
      if (event.type === "replay") options.onReplay(event.data);
      else if (event.type === "output") options.onOutput(event.data);
      else if (event.type === "exit") options.onExit(event.exitCode);
      else if (event.type === "error") {
        process.stderr.write(`${event.message}\n`);
        framed.close();
      }
    },
    frameCodecForProtocolVersion(record.protocolVersion),
  );
  socket.once("close", () => options.onClose());
  const hello: TerminalWorkerObserverHello = {
    type: "hello",
    secret: record.secret,
    protocolVersion: typeof record.protocolVersion === "number" ? record.protocolVersion : 0,
    role: "observer",
  };
  framed.send(hello);

  return {
    terminalId,
    write: (data) => framed.send({ type: "input", data } satisfies TerminalWorkerObserverRequest),
    resize: (rows, cols) =>
      framed.send({ type: "resize", rows, cols } satisfies TerminalWorkerObserverRequest),
    close: () => framed.close(),
  };
}
