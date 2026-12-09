// Writes src/api/capabilities.json, the data behind the capability_matrix
// tool: for each community mod that scripts/crawl.ts saved, its slug, repo,
// the commit read, its license, and the names of the `$` methods and events
// its hooks use. Names only: no code, no prose. The crawl's community/ folder
// holds third-party code and stays gitignored; this file holds none of it.
//
// A name counts only when it is part of the mod API: a `$` method whose noun
// is in src/api/manifest.json, and an event the manifest lists. That drops the
// JXA bridge ($.NSWorkspace…), a mod's own globals and Node stream events
// ("data", "end") that the crawl's pattern also caught.
//
//   node scripts/capability-matrix.ts [community/usage.json]
import { readFileSync, writeFileSync } from "node:fs";

import type { ApiNames } from "../src/server/api/types.ts";

interface Usage {
  slug: string;
  repo: string;
  sha: string;
  license: string | null;
  methods: string[];
  events: string[];
}

const file = process.argv[2] ?? new URL("../community/usage.json", import.meta.url).pathname;
const usage = JSON.parse(readFileSync(file, "utf8")) as Record<string, Usage>;
const manifest = JSON.parse(readFileSync(new URL("../src/api/manifest.json", import.meta.url), "utf8")) as ApiNames;
const nouns = new Set(Object.keys(manifest.nouns));
const events = new Set(manifest.events);

const isApiMethod = (name: string): boolean => {
  const m = /^\$\.([a-z][\w$]*)\.([A-Za-z_$][\w$]*)$/.exec(name);
  return m !== null && nouns.has(m[1]!);
};

const mods = Object.values(usage)
  .map((u) => ({
    slug: u.slug,
    repo: u.repo,
    sha: u.sha,
    license: u.license,
    methods: [...new Set(u.methods.filter(isApiMethod))].sort(),
    events: [...new Set(u.events.filter((e) => events.has(e)))].sort(),
  }))
  .filter((m) => m.methods.length + m.events.length > 0)
  .sort((a, b) => a.slug.localeCompare(b.slug));

const out = { build: manifest.build, mods };
writeFileSync(new URL("../src/api/capabilities.json", import.meta.url), `${JSON.stringify(out, null, 2)}\n`);
console.log(`src/api/capabilities.json: ${mods.length} mods (of ${Object.keys(usage).length} crawled), names checked against ${manifest.build}`);
