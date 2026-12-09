// The Cloudflare Worker entry (wrangler.jsonc "main"). It only wires the
// bundled files and the bindings to createWorker in app.ts:
//
//   dist/apps/mods.html   the single-file app the views draw from (npm run build)
//   dist-worker/kb.txt    the knowledge data (node build.mjs --worker)
//
// Both come in as text through wrangler's Text module rule.
import viewHtml from "../../dist/apps/mods.html";
import kbText from "../../dist-worker/kb.txt";
import plugin from "../../.claude-plugin/plugin.json" with { type: "json" };
import { type WorkerEnv, createWorker } from "./app.ts";
import { parseKbData } from "./kb-data.ts";

const worker = createWorker({
  viewHtml,
  kb: () => parseKbData(kbText),
  version: plugin.version,
  // Workers' shared cache; absent outside the Workers runtime.
  cache: () => (globalThis as { caches?: { default?: Cache } }).caches?.default ?? null,
});

export default {
  fetch: (request: Request, env: WorkerEnv): Promise<Response> => worker.fetch(request, env),
};
