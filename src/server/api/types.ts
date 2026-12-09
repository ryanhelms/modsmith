// The live mod API: the types file the user's own Claude Code writes, read at
// runtime. modsmith ships no copy of it (it is Anthropic's text); it ships
// only a manifest of names (src/api/manifest.json), which api_drift compares
// with the live file.

import { readFile, readdir, stat } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

export interface ApiNames {
  /** The build the names were read from, such as "2.1.337", or null when unknown. */
  build: string | null;
  nouns: Record<string, string[]>;
  events: string[];
  exports: string[];
}

export interface TypesFile {
  path: string;
  build: string | null;
  text: string;
}

const MODULE_START = /^declare module ['"]claude-code['"] \{$/m;

/** The text of the main `declare module 'claude-code'` block. */
function mainModule(dts: string): string {
  const m = MODULE_START.exec(dts);
  if (!m) return dts;
  const rest = dts.slice(m.index);
  const end = rest.search(/^\}$/m);
  return end > 0 ? rest.slice(0, end) : rest;
}

/** The lines of a `{ ... }` block that opens on `lines[start]`, by indentation. */
function blockAt(lines: string[], start: number): string[] {
  const indent = (lines[start]!.match(/^\s*/)?.[0] ?? "").length;
  const out: string[] = [];
  for (let i = start + 1; i < lines.length; i++) {
    const l = lines[i]!;
    const ind = (l.match(/^\s*/)?.[0] ?? "").length;
    if (l.trim().startsWith("}") && ind === indent) break;
    out.push(l);
  }
  return out;
}

/** Reads the nouns of `$`, the event names and the exported names from a types file. */
export function extractNames(dts: string, build: string | null = null): ApiNames {
  const mod = mainModule(dts);
  const lines = mod.split("\n");
  const nouns: Record<string, string[]> = {};
  const events = new Set<string>();
  const exports = new Set<string>();

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    const ex = l.match(/^\s{2}export (?:declare )?(?:type|interface|function|const|class) ([A-Za-z_$][\w$]*)/);
    if (ex) exports.add(ex[1]!);
    if (/^\s{2}(?:export )?interface CoreEngineInterface\b/.test(l)) {
      const body = blockAt(lines, i);
      const nounIndent = (body.find((b) => /^\s+[a-z][\w$]*\??: \{$/.test(b))?.match(/^\s*/)?.[0] ?? "      ").length;
      for (let j = 0; j < body.length; j++) {
        const nm = body[j]!.match(/^(\s*)([a-z][\w$]*)\??: \{$/);
        if (!nm || nm[1]!.length !== nounIndent) continue;
        const inner = blockAt(body, j);
        const methodIndent = nounIndent + 4;
        nouns[nm[2]!] = [
          ...new Set(
            inner
              .map((x) => x.match(new RegExp(`^\\s{${methodIndent}}(?:readonly )?([A-Za-z_$][\\w$]*)\\??\\s*[:(<]`)))
              .filter((x): x is RegExpMatchArray => x !== null)
              .map((x) => x[1]!),
          ),
        ].sort();
      }
    }
    if (/^\s{2}(?:export )?type (?:Engine|Core|Noun|Op)EventOf = \{$/.test(l)) {
      for (const b of blockAt(lines, i)) {
        const ev = b.match(/^\s{6}'([a-z][\w.-]*)'\??:/);
        if (ev) events.add(ev[1]!);
      }
    }
  }
  // ClassicEventOf maps each classic hook name to `classic.<Name>` through a
  // template, so its keys come from the hook_event_name literals instead.
  if (/type ClassicEventOf = \{/.test(dts)) {
    for (const m of dts.matchAll(/hook_event_name\??:\s*'([A-Za-z]+)'/g)) events.add(`classic.${m[1]}`);
  }
  return { build, nouns, events: [...events].sort(), exports: [...exports].sort() };
}

export interface Drift {
  added: string[];
  removed: string[];
}

const flat = (n: ApiNames): Set<string> =>
  new Set([
    ...Object.entries(n.nouns).flatMap(([noun, ms]) => [`$.${noun}`, ...ms.map((m) => `$.${noun}.${m}`)]),
    ...n.events.map((e) => `event ${e}`),
    ...n.exports.map((e) => `type ${e}`),
  ]);

/** What the live names add to, or remove from, the shipped manifest. */
export function compareNames(shipped: ApiNames, live: ApiNames): Drift {
  const a = flat(shipped);
  const b = flat(live);
  return { added: [...b].filter((x) => !a.has(x)).sort(), removed: [...a].filter((x) => !b.has(x)).sort() };
}

const VERSION = /^\d+\.\d+\.\d+$/;

async function isFile(p: string): Promise<boolean> {
  try {
    return (await stat(p)).isFile();
  } catch {
    return false;
  }
}

async function dirs(p: string): Promise<string[]> {
  try {
    return (await readdir(p, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name);
  } catch {
    return [];
  }
}

const byVersion = (a: string, b: string): number => {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return (pa[i] ?? 0) - (pb[i] ?? 0);
  return 0;
};

export interface FindOptions {
  env: Record<string, string | undefined>;
  /** The running Claude Code's version, from `claude --version`, to prefer its own types. */
  build?: string | null;
  roots?: string[];
}

/**
 * Finds the live types file, in this order:
 *   1. MODSMITH_TYPES_FILE;
 *   2. the bundled plugin-authoring skill a Claude Code process wrote under
 *      <tmp>/claude-<uid>/bundled-skills/<build>/<hash>/plugin-authoring/types/claude-code.d.ts,
 *      preferring the running build, else the newest;
 *   3. a loaded mod's .claude-plugin/types/claude-code/index.d.ts under ~/.claude/dev-mods.
 * Null when none exists: the skill writes its file only once it has loaded in some session.
 */
export async function findTypesFile(options: FindOptions): Promise<{ path: string; build: string | null } | null> {
  const env = options.env["MODSMITH_TYPES_FILE"];
  if (env && (await isFile(env))) return { path: env, build: options.build ?? null };

  const uid = typeof process.getuid === "function" ? process.getuid() : 0;
  const roots = options.roots ?? [...new Set([join("/tmp", `claude-${uid}`), join("/private/tmp", `claude-${uid}`), join(tmpdir(), `claude-${uid}`)])];
  const found: { path: string; build: string }[] = [];
  for (const root of roots) {
    const base = join(root, "bundled-skills");
    for (const build of (await dirs(base)).filter((d) => VERSION.test(d))) {
      for (const hash of await dirs(join(base, build))) {
        const p = join(base, build, hash, "plugin-authoring", "types", "claude-code.d.ts");
        if (await isFile(p)) found.push({ path: p, build });
      }
    }
  }
  if (found.length) {
    const exact = options.build ? found.find((f) => f.build === options.build) : undefined;
    return exact ?? found.sort((a, b) => byVersion(b.build, a.build))[0]!;
  }

  const devMods = join(homedir(), ".claude", "dev-mods");
  for (const session of await dirs(devMods)) {
    for (const mod of await dirs(join(devMods, session))) {
      const p = join(devMods, session, mod, ".claude-plugin", "types", "claude-code", "index.d.ts");
      if (await isFile(p)) return { path: p, build: options.build ?? null };
    }
  }
  return null;
}

export async function loadTypes(options: FindOptions): Promise<TypesFile | null> {
  const f = await findTypesFile(options);
  return f ? { ...f, text: await readFile(f.path, "utf8") } : null;
}

/** The doc comment that ends right above line `at`, as plain lines. */
function docAbove(lines: string[], at: number): string[] {
  let i = at - 1;
  if (i < 0 || !lines[i]!.trim().endsWith("*/")) return [];
  const out: string[] = [];
  for (; i >= 0; i--) {
    const t = lines[i]!.trim();
    out.unshift(t.replace(/^\/\*\*\s?/, "").replace(/\s?\*\/$/, "").replace(/^\*\s?/, ""));
    if (t.startsWith("/**")) break;
  }
  return out.filter((x, k, a) => !(x === "" && (k === 0 || k === a.length - 1)));
}

export interface Lookup {
  kind: "method" | "noun" | "event" | "type";
  name: string;
  declaration: string;
  doc: string;
}

/** Finds `$.noun.method`, `$.noun`, an event name such as `tool.call`, or an exported type name in a types file. */
export function lookup(dts: string, query: string): Lookup | null {
  const mod = mainModule(dts);
  const lines = mod.split("\n");
  const dollar = query.trim().startsWith("$.");
  const q = query.trim().replace(/^\$\./, "").replace(/\(\)$/, "");
  // A bare dotted name is an event first ("tool.call"); "$.tool.call" is the method.
  const evLine = dollar ? -1 : lines.findIndex((l) => l.match(/^\s{6}'([a-z][\w.-]*)'\??:/)?.[1] === q);
  if (evLine >= 0) return { kind: "event", name: q, declaration: lines[evLine]!.trim(), doc: docAbove(lines, evLine).join("\n") };

  const core = lines.findIndex((l) => /^\s{2}(?:export )?interface CoreEngineInterface\b/.test(l));
  if (core >= 0 && /^[a-z][\w$]*(\.[A-Za-z_$][\w$]*)?$/.test(q) && !q.includes("-")) {
    const [noun, method] = q.split(".") as [string, string | undefined];
    const nounLine = lines.findIndex((l, i) => i > core && new RegExp(`^\\s{6}${noun}\\??: \\{$`).test(l));
    if (nounLine >= 0) {
      const body = blockAt(lines, nounLine);
      if (!method) {
        const methods = body.map((b) => b.match(/^\s{10}(?:readonly )?([A-Za-z_$][\w$]*)\??\s*[:(<]/)?.[1]).filter((x): x is string => !!x);
        return { kind: "noun", name: `$.${noun}`, declaration: `$.${noun}: { ${[...new Set(methods)].join(", ")} }`, doc: docAbove(lines, nounLine).join("\n") };
      }
      const rel = body.findIndex((b) => new RegExp(`^\\s{10}(?:readonly )?${method.replace(/\$/g, "\\$")}\\??\\s*[:(<]`).test(b));
      if (rel >= 0) {
        const abs = nounLine + 1 + rel;
        const decl: string[] = [];
        for (let i = abs; i < lines.length && decl.length < 30; i++) {
          decl.push(lines[i]!.replace(/^\s{10}/, ""));
          if (/;\s*$/.test(lines[i]!) && (lines[i + 1]?.match(/^\s*/)?.[0].length ?? 0) <= 10) break;
        }
        return { kind: "method", name: `$.${noun}.${method}`, declaration: decl.join("\n"), doc: docAbove(lines, abs).join("\n") };
      }
    }
  }

  const tLine = lines.findIndex((l) => new RegExp(`^\\s{2}export (?:declare )?(?:type|interface|function|const|class) ${q.replace(/\$/g, "\\$")}\\b`).test(l));
  if (tLine >= 0) {
    const decl: string[] = [];
    for (let i = tLine; i < lines.length && decl.length < 40; i++) {
      decl.push(lines[i]!.replace(/^\s{2}/, ""));
      if (i > tLine && /^\s{2}[}]/.test(lines[i]!)) break;
      if (i === tLine && /;\s*$/.test(lines[i]!)) break;
    }
    return { kind: "type", name: q, declaration: decl.join("\n"), doc: docAbove(lines, tLine).join("\n") };
  }
  return null;
}
