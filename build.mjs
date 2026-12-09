#!/usr/bin/env node
// Bundles the server and every dependency into dist/, which is what the plugin
// ships; installers install nothing. dist/ is never committed: CI and the
// marketplace's vendor workflow build it.
//
//   dist/server.mjs      the stdio MCP server that .mcp.json starts
//   dist/kb-index.json   the search index of knowledge/
import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { buildIndexFile } from "@ryanhelms/okf";

const root = dirname(fileURLToPath(import.meta.url));
const flag = process.argv.indexOf("--outdir");
const outdir = flag > 0 ? resolve(process.argv[flag + 1]) : join(root, "dist");
const { version } = JSON.parse(readFileSync(join(root, ".claude-plugin/plugin.json"), "utf8"));

mkdirSync(outdir, { recursive: true });
await build({
  absWorkingDir: root,
  entryPoints: { server: join(root, "src/server/index.ts") },
  outdir,
  outExtension: { ".js": ".mjs" },
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  legalComments: "none",
  charset: "utf8",
  define: { __MODSMITH_VERSION__: JSON.stringify(version) },
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  logLevel: "warning",
});
writeFileSync(join(outdir, "kb-index.json"), await buildIndexFile(join(root, "knowledge")));
console.log(`built ${outdir === join(root, "dist") ? "dist" : outdir}/{server.mjs,kb-index.json} ${version}`);
