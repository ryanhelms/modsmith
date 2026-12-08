// Vendored from ryanhelms/mcp-app-developer src/server/okf/load.ts (mcpapp-developer 0.1.0), copied 2026-12-08.
import { createHash } from "node:crypto";
import { readFile, readdir, stat } from "node:fs/promises";
import { join } from "node:path";

import { parseFile } from "./parse.js";
import type { Bundle, ParsedFile } from "./types.js";

/** Hidden entries and installed dependencies are never part of a bundle. */
const skip = (name: string): boolean => name.startsWith(".") || name === "node_modules";

/** Byte order, not locale order, so every machine walks a bundle the same way. */
const byName = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export class BundleNotFoundError extends Error {
  constructor(root: string) {
    super(`${root} is not a directory`);
    this.name = "BundleNotFoundError";
  }
}

/**
 * Reads every markdown file under `root`. Symbolic links are not followed, so a
 * bundle cannot reach outside its own folder.
 */
export async function loadBundle(root: string): Promise<Bundle> {
  const info = await stat(root).catch(() => null);
  if (!info?.isDirectory()) throw new BundleNotFoundError(root);

  const files: ParsedFile[] = [];
  const directories: string[] = [];
  const paths = new Set<string>();
  const raw = new Map<string, Uint8Array>();

  async function walk(rel: string): Promise<void> {
    directories.push(rel);
    paths.add(rel);
    const entries = (await readdir(join(root, rel), { withFileTypes: true }))
      .filter((e) => !skip(e.name))
      .sort((a, b) => byName(a.name, b.name));
    for (const entry of entries) {
      const path = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        await walk(path);
      } else if (entry.isFile()) {
        paths.add(path);
        if (entry.name.endsWith(".md")) {
          const bytes = await readFile(join(root, path));
          raw.set(path, bytes);
          files.push(parseFile(path, bytes));
        }
      }
    }
  }

  await walk("");
  files.sort((a, b) => byName(a.path, b.path));
  directories.sort(byName);
  return { root, files, directories, paths, digest: digestOf(files.map((f) => [f.path, raw.get(f.path) ?? new Uint8Array()])) };
}

/**
 * sha256 over every markdown file's bundle-relative path and bytes, in path
 * order. Two bundles with the same files have the same digest wherever they
 * sit on disk, which is what lets the build-time search index say which bundle
 * it was built from.
 */
function digestOf(entries: [string, Uint8Array][]): string {
  const hash = createHash("sha256");
  for (const [path, bytes] of entries) {
    hash.update(path);
    hash.update("\0");
    hash.update(String(bytes.length));
    hash.update("\0");
    hash.update(bytes);
  }
  return `sha256:${hash.digest("hex")}`;
}
