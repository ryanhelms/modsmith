#!/usr/bin/env node
// Flags any run of 12 words in knowledge/community/ that also appears in the
// fetched community sources (community/, gitignored). Concepts describe a
// technique and cite it; they never paste its code or prose.
// Usage: node scripts/copy-check.mjs [concept-dir] [sources-dir]
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const conceptDir = process.argv[2] ?? join(root, "knowledge/community");
const sourceDir = process.argv[3] ?? join(root, "community");
const N = 12;
const words = (t) => t.toLowerCase().match(/[a-z0-9_$.]+/g) ?? [];
const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));

const shingles = new Map();
for (const f of walk(sourceDir).filter((f) => !f.endsWith(".json"))) {
  const w = words(readFileSync(f, "utf8"));
  for (let i = 0; i + N <= w.length; i++) shingles.set(w.slice(i, i + N).join(" "), f.slice(sourceDir.length + 1));
}
let hits = 0;
for (const f of walk(conceptDir).filter((f) => f.endsWith(".md"))) {
  const w = words(readFileSync(f, "utf8").replace(/^---[\s\S]*?\n---\n/, ""));
  for (let i = 0; i + N <= w.length; i++) {
    const key = w.slice(i, i + N).join(" ");
    if (shingles.has(key)) {
      hits++;
      console.log(`${f.slice(conceptDir.length + 1)}: "${key}" (from ${shingles.get(key)})`);
      i += N - 1;
    }
  }
}
console.log(hits ? `${hits} copied runs of ${N} words.` : `No copied runs of ${N} words.`);
process.exitCode = hits ? 1 : 0;
