// Crawls claudemod.com's listed mods through modsmith's own network layer
// (host allowlist, robots.txt on every hop, rate limit) and saves the hooks
// sources of the top community mods to community/ (gitignored) for writing
// T4 technique concepts. Usage: node scripts/crawl.ts [count]
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { Catalog } from "../src/server/catalog/client.ts";
import { realExec } from "../src/server/exec.ts";
import { GitHubAuth } from "../src/server/github/auth.ts";
import { GitHub } from "../src/server/github/client.ts";
import { parseRepoRef } from "../src/server/github/repo-ref.ts";
import { Net } from "../src/server/net.ts";

const count = Number(process.argv[2] ?? 45);
const out = new URL("../community/", import.meta.url).pathname;
const net = new Net({ minGapMs: 400 });
const auth = new GitHubAuth({ env: process.env, exec: realExec, net });
const catalog = new Catalog(net);
const github = new GitHub(net, auth);

const cards = (await catalog.index()).sort((a, b) => (b.stars ?? 0) - (a.stars ?? 0));
console.log(`${cards.length} listed mods`);
const usage: Record<string, { slug: string; repo: string; sha: string; license: string | null; stars: number | null; sub: string; methods: string[]; events: string[]; files: string[] }> = {};

for (const card of cards) {
  if (Object.keys(usage).length >= count) break;
  try {
    const d = await catalog.get(card.slug);
    const ref = d.repository ? parseRepoRef(d.repository) : null;
    if (!ref || ref.owner.toLowerCase() === "anthropics") continue;
    const info = await github.repo(ref);
    const sha = await github.commit(ref, ref.ref ?? info.defaultBranch);
    const { files } = await github.tree(ref, sha);
    const src = files.filter((f) => /(^|\/)hooks\/.*\.(ts|tsx|js|mjs)$/.test(f.path) && !f.path.includes("node_modules/") && !/\.test\.|\.d\.ts$/.test(f.path) && f.size < 120_000).slice(0, 25);
    if (src.length === 0) continue;
    const dir = join(out, card.slug);
    mkdirSync(dir, { recursive: true });
    const methods = new Set<string>();
    const events = new Set<string>();
    for (const f of src) {
      const text = await github.file(ref, sha, f.path);
      if (text === null) continue;
      const local = join(dir, f.path.replaceAll("/", "__"));
      writeFileSync(local, text);
      for (const m of text.matchAll(/\$\.(\w+)\.(\w+)/g)) methods.add(`$.${m[1]}.${m[2]}`);
      for (const m of text.matchAll(/\bon\(\s*['"]([\w.:-]+)['"]/g)) events.add(m[1]!);
    }
    usage[card.slug] = { slug: card.slug, repo: `https://github.com/${ref.owner}/${ref.repo}${ref.path ? `/tree/${sha}/${ref.path}` : ""}`, sha, license: info.license ?? d.license, stars: d.stars ?? card.stars, sub: card.badges.join(" / "), methods: [...methods].sort(), events: [...events].sort(), files: src.map((f) => f.path) };
    writeFileSync(join(dir, "meta.json"), JSON.stringify({ ...usage[card.slug], name: d.name, description: d.description, author: d.author, page: d.url }, null, 2));
    console.log(`${Object.keys(usage).length}. ${card.slug} (${src.length} files, ${methods.size} methods, ${events.size} events)`);
  } catch (e) {
    console.log(`skip ${card.slug}: ${(e as Error).message}`);
  }
}
writeFileSync(join(out, "usage.json"), JSON.stringify(usage, null, 2));
console.log(`requests: ${net.log.length}; claudemod /api|/auth|/admin: ${net.log.filter((l) => /claudemod\.com\/(api|auth|admin)/i.test(l)).length}`);
