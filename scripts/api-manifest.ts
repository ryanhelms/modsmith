// Writes src/api/manifest.json: the names (nouns of $, their methods, events,
// exported types) in a Claude Code build's mod types. Names only, no prose:
// the types file itself is Anthropic's and stays in the gitignored snapshots/.
//
//   node scripts/api-manifest.ts snapshots/2.1.337/plugin-authoring/types/claude-code.d.ts 2.1.337
import { readFileSync, writeFileSync } from "node:fs";

import { extractNames } from "../src/server/api/types.ts";

const [file, build] = process.argv.slice(2);
if (!file || !build) {
  console.error("usage: node scripts/api-manifest.ts <claude-code.d.ts> <build>");
  process.exit(2);
}
const names = extractNames(readFileSync(file, "utf8"), build);
writeFileSync(new URL("../src/api/manifest.json", import.meta.url), `${JSON.stringify(names, null, 2)}\n`);
console.log(`src/api/manifest.json: ${build}, ${Object.keys(names.nouns).length} nouns, ${names.events.length} events, ${names.exports.length} exports`);
