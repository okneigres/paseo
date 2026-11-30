import pino from "pino";
import { createHostTransportFactory } from "@getpaseo/client/node";
import { importPublicKey, importSecretKey } from "@getpaseo/relay/e2ee";
import {
  admitSecuredRelaySocket,
  startRelayTransport,
  type SecuredRelaySocket,
} from "@getpaseo/server/relay-ingress";
import type { FilterConfig, FilterLink, StoredKeys } from "./config.js";
import { ConsumerPolicy } from "./policy.js";

/**
 * Registers every link's serverId on the relay and bridges each consumer that pairs through it to
 * the daemon: consumer <-E2EE-> filter <-E2EE-> daemon, one daemon connection per consumer, every
 * text frame passed through that consumer's policy. Binary frames (terminal streams, uploads) pass
 * as they are: the session that opened them was already scoped.
 */
export async function serve(config: FilterConfig, keys: StoredKeys): Promise<void> {
  const logger = pino({ level: process.env.PASEO_FILTER_LOG ?? "info" });
  if (config.links.length === 0)
    throw new Error("no links in the config; run `paseo-filter add` first");
  for (const link of config.links) {
    const stored = keys[link.serverId];
    if (!stored) throw new Error(`no key for link "${link.name}" (${link.serverId})`);
    const keyPair = {
      publicKey: importPublicKey(stored.publicKeyB64),
      secretKey: importSecretKey(stored.secretKeyB64),
    };
    const linkLogger = logger.child({ link: link.name });
    startRelayTransport({
      logger: linkLogger,
      relayEndpoint: config.relay.endpoint,
      relayUseTls: config.relay.useTls,
      serverId: link.serverId,
      attachSocket: (ws) =>
        admitSecuredRelaySocket(
          ws,
          { daemonKeyPair: keyPair, logger: linkLogger, requireProtectedMode: () => false },
          async (secured) => bridge(secured, config.daemon, link, linkLogger),
        ),
    });
    linkLogger.info({ serverId: link.serverId }, "link registered on the relay");
  }
  await new Promise<never>(() => {});
}

async function bridge(
  secured: SecuredRelaySocket,
  daemonLink: string,
  link: FilterLink,
  logger: pino.Logger,
): Promise<void> {
  const consumer = secured.socket;
  const policy = new ConsumerPolicy(link);
  const daemon = createHostTransportFactory(daemonLink)({ url: "ws://host-connector/ws" });
  const pending: Array<string | Uint8Array> = [];
  let daemonOpen = false;
  let closed = false;
  logger.info({ securityMode: secured.securityMode }, "consumer connected");

  const closeBoth = (why: string) => {
    if (closed) return;
    closed = true;
    logger.info({ why }, "consumer session closed");
    try {
      daemon.close();
    } catch {}
    try {
      consumer.close();
    } catch {}
  };

  const toDaemon = (data: string | Uint8Array) => {
    if (daemonOpen) void daemon.send(data);
    else pending.push(data);
  };

  consumer.on("message", (raw: unknown) => {
    const data = normalize(raw);
    if (typeof data !== "string") return toDaemon(data);
    const envelope = parse(data);
    if (!envelope) return;
    const verdict = policy.inbound(envelope);
    if (verdict.kind === "drop") {
      logger.info({ reason: verdict.reason }, "dropped");
      return;
    }
    toDaemon(JSON.stringify(verdict.message));
  });
  consumer.on("close", () => closeBoth("consumer closed"));
  consumer.on("error", () => closeBoth("consumer error"));

  daemon.onOpen(() => {
    daemonOpen = true;
    for (const data of pending.splice(0)) void daemon.send(data);
  });
  daemon.onMessage((raw, isBinary) => {
    const bytes = normalize(raw);
    if (isBinary) return void consumer.send(bytes);
    const data = typeof bytes === "string" ? bytes : Buffer.from(bytes).toString("utf8");
    const envelope = parse(data);
    if (!envelope) return;
    const verdict = policy.outbound(envelope);
    if (verdict.kind === "drop") {
      logger.debug({ reason: verdict.reason }, "dropped");
      return;
    }
    void consumer.send(JSON.stringify(verdict.message));
  });
  daemon.onClose(() => closeBoth("daemon closed"));
  daemon.onError(() => closeBoth("daemon error"));
}

function normalize(raw: unknown): string | Uint8Array {
  if (typeof raw === "string") return raw;
  if (raw instanceof Uint8Array) return raw;
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
  if (Array.isArray(raw)) return Buffer.concat(raw as Buffer[]);
  return String(raw);
}

function parse(data: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(data);
    return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
