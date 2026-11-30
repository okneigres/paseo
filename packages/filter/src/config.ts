import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseDocument, stringify } from "yaml";
import { z } from "zod";

/**
 * The filter's YAML config. Secrets (each link's private key) live next to it in
 * `<config>.keys.json`, mode 0600, never in the YAML.
 *
 * A rule list holds full project paths / provider ids / model ids, or "*" for everything.
 */
const RuleSchema = z.array(z.string().min(1)).default([]);

export const LinkSchema = z.object({
  name: z.string().min(1),
  serverId: z.string().min(1),
  publicKeyB64: z.string().min(1),
  url: z.string().min(1),
  projects: RuleSchema,
  providers: RuleSchema,
  models: RuleSchema,
});
export type FilterLink = z.infer<typeof LinkSchema>;

export const ConfigSchema = z.object({
  daemon: z.string().min(1),
  relay: z
    .object({ endpoint: z.string().min(1), useTls: z.boolean() })
    .default({ endpoint: "relay.paseo.sh:443", useTls: true }),
  appBaseUrl: z.string().default("https://app.paseo.sh"),
  links: z.array(LinkSchema).default([]),
  example: z.unknown().optional(),
});
export type FilterConfig = z.infer<typeof ConfigSchema>;

const KeysSchema = z.record(
  z.string(),
  z.object({ v: z.literal(2), publicKeyB64: z.string(), secretKeyB64: z.string() }),
);
export type StoredKeys = z.infer<typeof KeysSchema>;

export function keysPathFor(configPath: string): string {
  return `${configPath}.keys.json`;
}

export function readConfig(configPath: string): FilterConfig {
  const doc = parseDocument(readFileSync(configPath, "utf8"));
  return ConfigSchema.parse(doc.toJS());
}

export function writeConfig(configPath: string, config: FilterConfig, header: string): void {
  writeFileSync(configPath, `${header}\n${stringify(config, { lineWidth: 0 })}`);
}

export function readKeys(configPath: string): StoredKeys {
  const file = keysPathFor(configPath);
  if (!existsSync(file)) return {};
  return KeysSchema.parse(JSON.parse(readFileSync(file, "utf8")));
}

export function writeKeys(configPath: string, keys: StoredKeys): void {
  const file = keysPathFor(configPath);
  writeFileSync(file, `${JSON.stringify(keys, null, 2)}\n`, { mode: 0o600 });
  chmodSync(file, 0o600);
}

export function resolveConfigPath(value: string | undefined): string {
  return path.resolve(value ?? "paseo-filter.yaml");
}
