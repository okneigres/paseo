import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { Command } from "commander";
import { createHostClient } from "@getpaseo/client/node";
import { exportPublicKey, exportSecretKey, generateKeyPair } from "@getpaseo/relay/e2ee";
import { createConnectionOfferV2, encodeOfferToFragmentUrl } from "@getpaseo/server/relay-ingress";
import {
  readConfig,
  readKeys,
  resolveConfigPath,
  writeConfig,
  writeKeys,
  type FilterConfig,
} from "./config.js";
import { serve } from "./serve.js";

const HEADER = `# paseo-filter config — docs/fork/workspace-map-and-filter.md in the Paseo fork.
# Each entry under "links" is one pairing link. Rules list full project paths, provider ids and
# model ids; "*" means everything available. "example" lists what the daemon has right now.
# Changes apply after restarting "paseo-filter serve". Private keys live in <this file>.keys.json.`;

const program = new Command()
  .name("paseo-filter")
  .description("Extra Paseo pairing links that see only the allowed projects, providers and models")
  .option("-c, --config <path>", "config file", "paseo-filter.yaml");

program
  .command("create")
  .description("write the config, with everything the daemon has listed under 'example'")
  .requiredOption("--daemon <pairing-link>", "the daemon's own pairing link (owner access)")
  .action(async (options: { daemon: string }) => {
    const configPath = resolveConfigPath(program.opts().config);
    if (existsSync(configPath)) throw new Error(`${configPath} already exists`);
    const example = await describeDaemon(options.daemon);
    const config: FilterConfig = {
      daemon: options.daemon,
      relay: { endpoint: "relay.paseo.sh:443", useTls: true },
      appBaseUrl: "https://app.paseo.sh",
      links: [],
      example,
    };
    writeConfig(configPath, config, HEADER);
    console.log(`wrote ${configPath}`);
    console.log(
      `next: paseo-filter add <name> --projects <path,...|*> --providers <id,...|*> --models <id,...|*>`,
    );
  });

program
  .command("add <name>")
  .description("create a new pairing link with its own rules and append it to the config")
  .option("--projects <list>", "comma-separated full project paths, or *", "")
  .option("--providers <list>", "comma-separated provider ids, or *", "")
  .option("--models <list>", "comma-separated model ids, or *", "")
  .action(
    async (name: string, options: { projects: string; providers: string; models: string }) => {
      const configPath = resolveConfigPath(program.opts().config);
      const config = readConfig(configPath);
      if (config.links.some((link) => link.name === name))
        throw new Error(`link "${name}" already exists`);
      const keyPair = generateKeyPair();
      const publicKeyB64 = exportPublicKey(keyPair.publicKey);
      const serverId = `srv_flt_${randomBytes(9).toString("base64url")}`;
      const offer = await createConnectionOfferV2({
        serverId,
        daemonPublicKeyB64: publicKeyB64,
        relay: { endpoint: config.relay.endpoint, useTls: config.relay.useTls },
      });
      const url = encodeOfferToFragmentUrl({ offer, appBaseUrl: config.appBaseUrl });
      const keys = readKeys(configPath);
      keys[serverId] = { v: 2, publicKeyB64, secretKeyB64: exportSecretKey(keyPair.secretKey) };
      writeKeys(configPath, keys);
      config.links.push({
        name,
        serverId,
        publicKeyB64,
        url,
        projects: splitList(options.projects),
        providers: splitList(options.providers),
        models: splitList(options.models),
      });
      writeConfig(configPath, config, HEADER);
      console.log(`added "${name}"; pairing link:\n${url}`);
    },
  );

program
  .command("serve")
  .description("serve every link in the config")
  .action(async () => {
    const configPath = resolveConfigPath(program.opts().config);
    await serve(readConfig(configPath), readKeys(configPath));
  });

function splitList(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

async function describeDaemon(link: string): Promise<Record<string, unknown>> {
  const client = createHostClient(link, {
    clientId: "paseo-filter",
    clientType: "cli",
    reconnect: { enabled: false },
  });
  try {
    await client.connect();
    const projects = await client.listProjects();
    const snapshot = await client.getProvidersSnapshot();
    return {
      projects: projects.projects.map((project) => project.projectRootPath).sort(),
      providers: Object.fromEntries(
        snapshot.entries.map((entry) => [
          entry.provider,
          (entry.models ?? []).map((model) => model.id),
        ]),
      ),
    };
  } finally {
    await client.close();
  }
}

program.parseAsync().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
