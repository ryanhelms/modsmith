// Vendored from ryanhelms/mcp-app-developer src/server/kb/writer.ts (mcpapp-developer 0.1.0), copied 2026-12-08.
// Every write goes through here, in four steps, and nothing reaches the disk
// until the first three pass:
//
//   1. guard   the target root, and then every file, by real path (roots.ts);
//   2. plan    the concept files, each folder's index.md, and the log.md entry;
//   3. check   the bundle as it would be, with the OKF engine, before writing;
//   4. write   each file to a temporary name and rename it into place.
//
// Then the knowledge base is invalidated, so the next read sees the write.
import { randomBytes } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join, posix } from "node:path";

import { type Bundle, type Issue, type ParsedFile, RULES, checkBundle, loadBundle, parseFile } from "../okf/index.js";
import { firstHeading, folderTitle, newRootIndex, withConceptEntry, withFolderEntry, withLogEntries } from "./files.js";
import type { KnowledgeBase } from "./knowledge-base.js";
import { type Target, type WriteConfig, WriteGuard, WriteRefused, targetOf } from "./roots.js";

/** The check found problems in what would be written. Nothing was. */
export class CheckRefused extends Error {
  constructor(readonly issues: Issue[]) {
    super(`${issues.length} problem${issues.length === 1 ? "" : "s"} the OKF check found in what would be written`);
    this.name = "CheckRefused";
  }
}

/** What one write tool wants written, before the indexes and the log are worked out. */
export class ChangeSet {
  /** Concept files by bundle path, in the order they are written. */
  readonly concepts = new Map<string, string>();
  /** The index entry each concept gets in its folder's index.md. */
  readonly entries = new Map<string, { title: string; description: string }>();
  /** log.md lines, written under today's date. */
  readonly log: string[] = [];

  put(path: string, content: string, entry: { title: string; description: string }): void {
    this.concepts.set(path, content);
    this.entries.set(path, entry);
  }
}

export interface Written {
  /** Absolute path, as the person can open it. */
  file: string;
  /** Bundle-relative path. */
  path: string;
  action: "created" | "updated";
}

export interface WriteResult {
  target: Target;
  written: Written[];
}

const ISSUE_KEY = (i: Issue): string => `${i.rule}\u0000${i.path}\u0000${i.message}`;
const byPath = (a: ParsedFile, b: ParsedFile): number => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
const parentOf = (path: string): string => (posix.dirname(path) === "." ? "" : posix.dirname(path));
const indexOf = (folder: string): string => (folder ? `${folder}/index.md` : "index.md");

/** One bundle seen through several layers, later files replacing earlier ones, with `changes` applied on top. */
export function mergedBundle(root: string, bundles: readonly Bundle[], changes: ReadonlyMap<string, string>): Bundle {
  const files = new Map<string, ParsedFile>();
  const directories = new Set<string>([""]);
  const paths = new Set<string>([""]);
  for (const b of bundles) {
    for (const f of b.files) files.set(f.path, f);
    for (const d of b.directories) directories.add(d);
    for (const p of b.paths) paths.add(p);
  }
  for (const [path, content] of changes) {
    files.set(path, parseFile(path, Buffer.from(content, "utf8")));
    paths.add(path);
    for (let d = parentOf(path); d; d = parentOf(d)) {
      directories.add(d);
      paths.add(d);
    }
  }
  return { root, files: [...files.values()].sort(byPath), directories: [...directories].sort(), paths, digest: "merged" };
}

/** The issue rows a refusal shows, in the kb_check format. */
export function issueRows(issues: readonly Issue[]): string[] {
  const where = issues.map((i) => (i.line ? `${i.path}:${i.line}` : i.path));
  const width = Math.max(0, ...where.map((w) => w.length));
  const ruleWidth = Math.max(0, ...issues.map((i) => i.rule.length));
  return issues.map((issue, n) => {
    const rule = RULES[issue.rule];
    const basis = rule.basis === "bundle" ? "bundle rule" : `OKF 0.2 ${rule.section}`;
    return `${issue.severity.padEnd(7)} ${(where[n] ?? "").padEnd(width)}  ${issue.rule.padEnd(ruleWidth)}  ${issue.message} (${basis})`;
  });
}

export interface WriterOptions {
  config: WriteConfig;
  kb: KnowledgeBase;
  /** The shipped bundle: read under the overlay when checking, never written. */
  shippedRoot: string;
  now: () => Date;
}

export class KbWriter {
  readonly config: WriteConfig;
  private readonly guard: WriteGuard;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly options: WriterOptions) {
    this.config = options.config;
    this.guard = new WriteGuard(options.config);
  }

  target(): Target {
    return targetOf(this.config);
  }

  /** Throws WriteRefused when the target root may not be written at all. */
  async checkTarget(): Promise<void> {
    await this.guard.checkRoot(this.target());
  }

  /** "2026-10-28T12:00:00Z": a timestamp the check accepts, with no milliseconds. */
  stamp(): string {
    return this.options.now().toISOString().replace(/\.\d{3}Z$/, "Z");
  }

  /** One write at a time, so two calls never both read and rewrite one index.md or log.md. */
  serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => {});
    return run;
  }

  /** A file of the target layer, or null when it has none. */
  async readTarget(path: string): Promise<string | null> {
    return readFile(join(this.target().root, ...path.split("/")), "utf8").catch(() => null);
  }

  /** The heading the shipped bundle gives a folder's index.md, if it has one. */
  private async shippedHeading(folder: string): Promise<string | null> {
    const text = await readFile(join(this.options.shippedRoot, ...indexOf(folder).split("/")), "utf8").catch(() => null);
    return text === null ? null : firstHeading(text);
  }

  /** Adds each concept's folder index.md, and the chain of index.md up to the root, to `files`. */
  private async planIndexes(set: ChangeSet, files: Map<string, string>): Promise<void> {
    const kind = this.target().kind;
    const current = async (path: string): Promise<string | null> => files.get(path) ?? (await this.readTarget(path));
    const fresh = async (folder: string): Promise<string> =>
      folder ? `# ${(await this.shippedHeading(folder)) ?? folderTitle(folder)}\n` : newRootIndex(kind);

    for (const [path, entry] of set.entries) {
      const folder = parentOf(path);
      const indexPath = indexOf(folder);
      const before = await current(indexPath);
      const base = before ?? (await fresh(folder));
      const next = withConceptEntry(base, indexPath, path, entry.title, entry.description);
      if (next !== null || before === null) files.set(indexPath, next ?? base);

      for (let child = folder; child; child = parentOf(child)) {
        const parent = parentOf(child);
        const parentIndex = indexOf(parent);
        const was = await current(parentIndex);
        const text = was ?? (await fresh(parent));
        const childIndex = files.get(indexOf(child)) ?? (await this.readTarget(indexOf(child)));
        const title = (childIndex === null ? null : firstHeading(childIndex)) ?? folderTitle(child);
        const updated = withFolderEntry(text, parentIndex, child, title);
        if (updated !== null || was === null) files.set(parentIndex, updated ?? text);
      }
    }
  }

  /**
   * The errors that block a write: any error in a concept being written, and
   * any error elsewhere that the write would add. The overlay is checked as
   * reads see it, over the shipped bundle; a write root is checked alone,
   * because it is a whole bundle that must pass okf-check by itself.
   */
  private async check(files: ReadonlyMap<string, string>, conceptPaths: ReadonlySet<string>): Promise<Issue[]> {
    const target = this.target();
    const roots = target.kind === "write-root" ? [target.root] : [this.options.shippedRoot, target.root];
    const bundles: Bundle[] = [];
    for (const root of roots) {
      try {
        bundles.push(await loadBundle(root));
      } catch {
        // A layer nobody has written to yet has nothing to check.
      }
    }
    const now = this.options.now();
    const errors = (b: Bundle): Issue[] => checkBundle(b, { now }).issues.filter((i) => i.severity === "error");
    const before = new Set(errors(mergedBundle(target.root, bundles, new Map())).map(ISSUE_KEY));
    return errors(mergedBundle(target.root, bundles, files)).filter((i) => conceptPaths.has(i.path) || !before.has(ISSUE_KEY(i)));
  }

  /** Throws WriteRefused when any planned file resolves into a protected root or out of the target. */
  private async guardAll(files: ReadonlyMap<string, string>): Promise<void> {
    const target = this.target();
    for (const path of files.keys()) await this.guard.checkFile(target, join(target.root, ...path.split("/")));
  }

  /** Writes every file, or none: each path is guarded before the first byte is written. */
  private async commit(files: ReadonlyMap<string, string>): Promise<Written[]> {
    const target = this.target();
    await this.guardAll(files);
    const plans: { path: string; file: string; content: string; created: boolean }[] = [];
    for (const [path, content] of files) {
      const file = join(target.root, ...path.split("/"));
      const old = await readFile(file, "utf8").catch(() => null);
      if (old === content) continue;
      plans.push({ path, file, content, created: old === null });
    }
    const written: Written[] = [];
    for (const p of plans) {
      await mkdir(dirname(p.file), { recursive: true });
      // Again after the folders exist, so the real path is the one written.
      const real = await this.guard.checkFile(target, p.file);
      const temp = join(dirname(real), `.${basename(real)}.${process.pid}-${randomBytes(4).toString("hex")}.tmp`);
      await writeFile(temp, p.content, { flag: "wx" });
      try {
        // A rename replaces a link at the destination; it never writes through one.
        await rename(temp, real);
      } catch (error) {
        await rm(temp, { force: true });
        throw error;
      }
      written.push({ file: p.file, path: p.path, action: p.created ? "created" : "updated" });
    }
    return written;
  }

  /**
   * Guards, plans, checks and writes one change set. Throws WriteRefused or
   * CheckRefused with nothing written.
   */
  apply(set: ChangeSet): Promise<WriteResult> {
    return this.serial(async () => {
      await this.checkTarget();
      const files = new Map(set.concepts);
      await this.planIndexes(set, files);
      if (set.log.length) {
        const date = this.stamp().slice(0, 10);
        files.set("log.md", withLogEntries(await this.readTarget("log.md"), date, set.log));
      }
      // The guard first, so no check result can hide a write into the plugin.
      await this.guardAll(files);
      const blocking = await this.check(files, new Set(set.concepts.keys()));
      if (blocking.length) throw new CheckRefused(blocking);
      const written = await this.commit(files);
      this.options.kb.invalidate();
      return { target: this.target(), written };
    });
  }
}

export { WriteRefused };
