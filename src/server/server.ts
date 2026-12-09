import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { createKnowledgeBase } from "@ryanhelms/okf/kb/knowledge-base";

import shippedManifest from "../api/manifest.json" with { type: "json" };
import { type ApiNames, type TypesFile, loadTypes } from "./api/types.ts";
import { Catalog } from "./catalog/client.ts";
import { type Exec, realExec } from "./exec.ts";
import { GitHubAuth } from "./github/auth.ts";
import { GitHub } from "./github/client.ts";
import { Ratings } from "./kb/ratings.ts";
import { type Fetch, Net } from "./net.ts";
import { registerApi } from "./tools/api.ts";
import { registerAuth } from "./tools/auth.ts";
import { registerCatalog } from "./tools/catalog.ts";
import { registerDev } from "./tools/dev.ts";
import { registerKnowledge } from "./tools/knowledge.ts";
import { registerSource } from "./tools/source.ts";

declare const __MODSMITH_VERSION__: string;

export const SERVER_NAME = "modsmith";

export const INSTRUCTIONS =
  "modsmith: tools for building Claude Code mods (the hooks-module plugins that change Claude Code's own interface and behaviour). Not for MCP Apps. Knowledge: kb_search then kb_read; every answer carries a source tier (T1 engine types … T5 social posts) and a stability, and a T4/T5, fragile or undocumented fact is a lead to check, not a fact. api_lookup reads the mod types of the Claude Code installed here; api_drift says whether the knowledge is behind that build. Community: search_mods, get_mod, browse_new and find_similar read claudemod.com (never its /api/); find_capability searches GitHub code for mods using an API. Reuse: mod_source reads a mod's code at a commit; extract_technique copies it under an attribution header with the license, which you keep when pasting. Build: scaffold_mod starts a mod that validates; validate_mod runs claude plugin validate and test. GitHub: github_status, github_login. modsmith never explains how to get around permission prompts, safety hooks, approval checks or the auto-mode classifier.";

export interface ServerOptions {
  knowledgeRoot: string;
  indexFile?: string | undefined;
  env?: Record<string, string | undefined>;
  fetch?: Fetch;
  exec?: Exec;
  /** The live types file; by default found on this machine on each call. */
  types?: () => Promise<TypesFile | null>;
  manifest?: ApiNames;
  now?: () => Date;
  /** Passed to Net; tests set 0 so recorded replies come back at once. */
  minGapMs?: number;
  /** Where a saved sign-in lives off macOS, and which platform rules apply; tests set both. */
  tokenFile?: string;
  platform?: NodeJS.Platform;
}

export function createServer(options: ServerOptions): McpServer {
  const env = options.env ?? process.env;
  const exec = options.exec ?? realExec;
  const now = options.now ?? (() => new Date());
  const net = new Net({ ...(options.fetch ? { fetch: options.fetch } : {}), ...(options.minGapMs !== undefined ? { minGapMs: options.minGapMs } : {}), now: () => now().getTime() });
  const auth = new GitHubAuth({ env, exec, net, ...(options.tokenFile ? { tokenFile: options.tokenFile } : {}), ...(options.platform ? { platform: options.platform } : {}) });
  const github = new GitHub(net, auth);
  const catalog = new Catalog(net, { now: () => now().getTime() });

  let build: string | null | undefined;
  const claudeBuild = async (): Promise<string | null> => {
    if (build === undefined) {
      const r = await exec("claude", ["--version"], { timeoutMs: 10_000 });
      build = r.code === 0 ? (r.stdout.match(/\d+\.\d+\.\d+/)?.[0] ?? null) : null;
    }
    return build;
  };
  const types = options.types ?? (async () => loadTypes({ env, build: await claudeBuild() }));

  const server = new McpServer({ name: SERVER_NAME, version: typeof __MODSMITH_VERSION__ === "string" ? __MODSMITH_VERSION__ : "dev" }, { instructions: INSTRUCTIONS });
  const kb = createKnowledgeBase([{ origin: "shipped", root: options.knowledgeRoot, indexFile: options.indexFile }]);

  registerKnowledge(server, { kb, ratings: new Ratings(), now });
  registerApi(server, { manifest: options.manifest ?? (shippedManifest as ApiNames), types });
  registerCatalog(server, { catalog, github });
  registerSource(server, { catalog, github });
  registerDev(server, { exec });
  registerAuth(server, auth);
  return server;
}
