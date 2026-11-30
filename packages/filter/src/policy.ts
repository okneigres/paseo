import { INBOUND_RULES, OUTBOUND_RULES, type FilterRule } from "./rules.js";
import type { FilterLink } from "./config.js";

/**
 * Object-level scoping for one consumer session: which projects, providers and models it may see
 * and use. Message types are gated by src/rules.ts; this decides inside `scope` messages.
 *
 * A JSON object "belongs" somewhere when it carries an absolute path under one of the PATH_KEYS:
 * it is allowed when any of its paths lies inside an allowed project root. Paths and ids of
 * allowed objects the daemon sends are remembered, so worktrees, workspace ids and agent ids of
 * allowed projects pass later requests that name them. A provider/model field outside the rules
 * is refused the same way.
 */

const PATH_KEYS = new Set([
  "cwd",
  "path",
  "projectPath",
  "projectRootPath",
  "rootPath",
  "workspaceDirectory",
  "directory",
  "worktreePath",
  "repoPath",
  "targetPath",
  "checkoutPath",
  "workingDirectory",
  "iconWorkingDir",
]);
const ID_KEYS = new Set(["workspaceId", "agentId", "projectId", "terminalId", "id"]);

export type Verdict = { kind: "forward"; message: unknown } | { kind: "drop"; reason: string };

export class ConsumerPolicy {
  private readonly allowedRoots = new Set<string>();
  private readonly allowedIds = new Set<string>();
  private readonly deniedIds = new Set<string>();
  private readonly allProjects: boolean;
  private readonly allProviders: boolean;
  private readonly allModels: boolean;
  private readonly providers: Set<string>;
  private readonly models: Set<string>;

  constructor(link: FilterLink) {
    this.allProjects = link.projects.includes("*");
    this.allProviders = link.providers.includes("*");
    this.allModels = link.models.includes("*");
    for (const root of link.projects) if (root !== "*") this.allowedRoots.add(stripSlash(root));
    this.providers = new Set(link.providers);
    this.models = new Set(link.models);
  }

  /** Consumer -> daemon. */
  inbound(envelope: Record<string, unknown>): Verdict {
    if (envelope.type === "hello") return { kind: "forward", message: rewriteHello(envelope) };
    if (envelope.type !== "session") return { kind: "forward", message: envelope };
    const message = envelope.message as Record<string, unknown> | undefined;
    const type = String(message?.type ?? "");
    const rule = (INBOUND_RULES as Record<string, FilterRule>)[type];
    if (rule === undefined || rule === "deny")
      return { kind: "drop", reason: `inbound ${type} denied` };
    if (rule === "pass") return { kind: "forward", message: envelope };
    const refusal = this.refuseInbound(message);
    if (refusal) return { kind: "drop", reason: `inbound ${type}: ${refusal}` };
    return { kind: "forward", message: envelope };
  }

  /** Daemon -> consumer. */
  outbound(envelope: Record<string, unknown>): Verdict {
    if (envelope.type !== "session") return { kind: "forward", message: envelope };
    const message = envelope.message as Record<string, unknown> | undefined;
    const type = String(message?.type ?? "");
    const rule = (OUTBOUND_RULES as Record<string, FilterRule>)[type];
    if (rule === undefined || rule === "deny")
      return { kind: "drop", reason: `outbound ${type} denied` };
    if (rule === "pass") return { kind: "forward", message: envelope };
    const payload = message?.payload;
    // a single foreign object as the whole payload: drop the message
    if (isObject(payload) && this.belongs(payload) === false) {
      return { kind: "drop", reason: `outbound ${type}: foreign object` };
    }
    const filtered = this.filterValue(message, null);
    return { kind: "forward", message: { ...envelope, message: filtered } };
  }

  // ---- internals ----

  private refuseInbound(value: unknown, parentKey: string | null = null): string | null {
    if (Array.isArray(value)) {
      for (const item of value) {
        const r = this.refuseInbound(item, parentKey);
        if (r) return r;
      }
      return null;
    }
    if (!isObject(value)) return null;
    for (const [key, v] of Object.entries(value)) {
      if (typeof v === "string") {
        if (PATH_KEYS.has(key) && v.startsWith("/") && !this.pathAllowed(v)) return `path ${v}`;
        if (ID_KEYS.has(key) && key !== "id" && this.deniedIds.has(v)) return `${key} ${v}`;
        if (key === "provider" && !this.providerAllowed(v)) return `provider ${v}`;
        if ((key === "model" || key === "modelId") && !this.modelAllowed(v)) return `model ${v}`;
      } else {
        const r = this.refuseInbound(v, key);
        if (r) return r;
      }
    }
    return null;
  }

  /** true / false when the object carries paths or a known id; null when it says nothing. */
  private belongs(obj: Record<string, unknown>): boolean | null {
    if (this.allProjects) return true;
    let sawPath = false;
    for (const [key, v] of Object.entries(obj)) {
      if (typeof v !== "string") continue;
      if (PATH_KEYS.has(key) && v.startsWith("/")) {
        sawPath = true;
        if (this.pathAllowed(v)) return true;
      }
    }
    if (sawPath) return false;
    for (const [key, v] of Object.entries(obj)) {
      if (typeof v !== "string" || !ID_KEYS.has(key)) continue;
      if (this.allowedIds.has(v)) return true;
      if (this.deniedIds.has(v)) return false;
    }
    return null;
  }

  private remember(obj: Record<string, unknown>, allowed: boolean): void {
    for (const [key, v] of Object.entries(obj)) {
      if (typeof v !== "string") continue;
      if (ID_KEYS.has(key)) (allowed ? this.allowedIds : this.deniedIds).add(v);
      if (allowed && PATH_KEYS.has(key) && v.startsWith("/")) this.allowedRoots.add(stripSlash(v));
    }
  }

  private filterValue(value: unknown, parentKey: string | null): unknown {
    if (Array.isArray(value)) {
      const out: unknown[] = [];
      for (const item of value) {
        if (isObject(item)) {
          const owner = this.belongs(item);
          if (owner === false) {
            this.remember(item, false);
            continue;
          }
          if (owner === true) this.remember(item, true);
          if (typeof item.provider === "string" && !this.providerAllowed(item.provider)) continue;
          if (
            parentKey === "models" &&
            typeof item.id === "string" &&
            !this.modelAllowed(item.id)
          ) {
            continue;
          }
        }
        out.push(this.filterValue(item, parentKey));
      }
      return out;
    }
    if (!isObject(value)) return value;
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value)) out[key] = this.filterValue(v, key);
    return out;
  }

  private pathAllowed(p: string): boolean {
    if (this.allProjects) return true;
    const path = stripSlash(p);
    for (const root of this.allowedRoots) {
      if (path === root || path.startsWith(`${root}/`)) return true;
    }
    return false;
  }

  private providerAllowed(provider: string): boolean {
    return this.allProviders || this.providers.has(provider);
  }

  private modelAllowed(model: string): boolean {
    return this.allModels || this.models.has(model);
  }
}

/**
 * Ask the daemon for plain provider snapshots: the compact and by-reference forms would hide
 * models from the filter.
 */
function rewriteHello(hello: Record<string, unknown>): Record<string, unknown> {
  const capabilities = isObject(hello.capabilities) ? { ...hello.capabilities } : undefined;
  if (capabilities) {
    delete capabilities.compact_provider_snapshots;
    delete capabilities.provider_snapshot_references;
  }
  return capabilities ? { ...hello, capabilities } : hello;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function stripSlash(p: string): string {
  return p.length > 1 && p.endsWith("/") ? p.slice(0, -1) : p;
}
