// Vendored from ryanhelms/mcp-app-developer src/server/okf/check.ts (mcpapp-developer 0.1.0), copied 2026-12-08.
import { posix } from "node:path";

import { loadBundle } from "./load.js";
import { footnotes, headings, lineAt, links, resolveLink, stripCode } from "./markdown.js";
import { RULES, type RuleId } from "./rules.js";
import type { Bundle, CheckOptions, CheckReport, Issue, ParsedFile } from "./types.js";

type Mapping = Record<string, unknown>;

const isMapping = (v: unknown): v is Mapping => typeof v === "object" && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;
const show = (v: unknown): string => JSON.stringify(v) ?? String(v);

// ISO 8601 date and time with an explicit offset: Z, +hh:mm or +hhmm (OKF 0.2 §5).
const TIMESTAMP = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
// OKF 0.2 §7: <producer>/<version>, human:<id> or process:<id>.
const ACTOR = /^(?:human:\S+|process:\S+|[^\s/:]+\/\S+)$/;
// A source id becomes sources/<id>.md and a footnote label [^id].
const SOURCE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const STATUSES = ["draft", "stable", "deprecated"];

/** A real calendar date: Date.parse("2026-02-30") quietly rolls over to March. */
function realDate(y: string, m: string, d: string): boolean {
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  return date.getUTCFullYear() === Number(y) && date.getUTCMonth() === Number(m) - 1 && date.getUTCDate() === Number(d);
}

function isTimestamp(v: unknown): v is string {
  if (typeof v !== "string") return false;
  const m = TIMESTAMP.exec(v);
  if (!m || !realDate(m[1] ?? "", m[2] ?? "", m[3] ?? "")) return false;
  return Number(m[4]) < 24 && Number(m[5]) < 60 && Number(m[6] ?? 0) < 60 && !Number.isNaN(Date.parse(v));
}

class Collector {
  readonly issues: Issue[] = [];

  add(rule: RuleId, path: string, message: string, line?: number): void {
    const { severity, basis } = RULES[rule];
    this.issues.push({ rule, severity, basis, path, ...(line ? { line } : {}), message });
  }
}

/** The sources records of one concept that the bundle-level rules compare. */
interface Citation {
  path: string;
  id: string;
  resource: string;
}

function checkTimestamp(out: Collector, path: string, field: string, value: unknown): void {
  if (value !== undefined && !isTimestamp(value)) {
    out.add("timestamp", path, `${field} is ${show(value)}; write an ISO 8601 datetime with a UTC offset, such as "2026-10-28T12:00:00Z"`);
  }
}

function checkActor(out: Collector, path: string, field: string, value: string): void {
  if (!ACTOR.test(value)) {
    out.add("actor", path, `${field} is ${show(value)}; use <producer>/<version>, human:<id> or process:<id>`);
  }
}

function checkUsageWindow(out: Collector, path: string, field: string, value: unknown): void {
  if (value === undefined) return;
  if (!isMapping(value)) {
    out.add("sources-shape", path, `${field} must be a mapping with from and to`);
    return;
  }
  checkTimestamp(out, path, `${field}.from`, value.from);
  checkTimestamp(out, path, `${field}.to`, value.to);
}

function checkFields(out: Collector, file: ParsedFile, fm: Mapping): void {
  const { path } = file;
  for (const key of ["title", "description", "resource"]) {
    if (fm[key] !== undefined && typeof fm[key] !== "string") out.add("field-shape", path, `${key} must be a string, not ${show(fm[key])}`);
  }
  if (fm.tags !== undefined && !(Array.isArray(fm.tags) && fm.tags.every((t) => typeof t === "string"))) {
    out.add("field-shape", path, `tags must be a list of strings, not ${show(fm.tags)}`);
  }
  if (fm.status !== undefined && !STATUSES.includes(fm.status as string)) {
    out.add("field-shape", path, `status is ${show(fm.status)}; use draft, stable or deprecated`);
  }
  if (fm.type === "Attested Computation" && !isText(fm.runtime)) {
    out.add("field-shape", path, "an Attested Computation needs a runtime (OKF 0.2 §10.2)");
  }
  checkTimestamp(out, path, "stale_after", fm.stale_after);
}

function checkGenerated(out: Collector, path: string, generated: unknown): void {
  if (generated === undefined) {
    out.add("provenance", path, "no generated; record who wrote this and when, as generated: { by, at }");
    return;
  }
  if (!isMapping(generated)) {
    out.add("generated-shape", path, `generated must be a mapping with by and at, not ${show(generated)}`);
    return;
  }
  if (!isText(generated.by)) out.add("generated-shape", path, "generated has no by");
  else checkActor(out, path, "generated.by", generated.by);
  if (generated.at === undefined) out.add("provenance", path, "generated has no at");
  else checkTimestamp(out, path, "generated.at", generated.at);
}

function checkVerified(out: Collector, path: string, verified: unknown): void {
  if (verified === undefined) return;
  // OKF 0.2 §5.2: a bare mapping is a one-element list.
  const events = isMapping(verified) ? [verified] : verified;
  if (!Array.isArray(events)) {
    out.add("verified-shape", path, `verified must be a { by, at } mapping or a list of them, not ${show(verified)}`);
    return;
  }
  events.forEach((event: unknown, n) => {
    const field = isMapping(verified) ? "verified" : `verified[${n}]`;
    if (!isMapping(event) || !isText(event.by) || event.at === undefined) {
      out.add("verified-shape", path, `${field} must have by and at`);
      return;
    }
    checkActor(out, path, `${field}.by`, event.by);
    if (!event.by.startsWith("human:")) {
      out.add("verified-human", path, `${field}.by is ${show(event.by)}; only a person verifies here, as human:<id>`);
    }
    checkTimestamp(out, path, `${field}.at`, event.at);
  });
}

/** Checks one concept's sources and returns the ids its footnotes may use, and its citations. */
function checkSources(out: Collector, path: string, fm: Mapping): { ids: Set<string>; citations: Citation[] } {
  const ids = new Set<string>();
  const citations: Citation[] = [];
  checkUsageWindow(out, path, "usage_window", fm.usage_window);
  if (fm.sources === undefined) return { ids, citations };
  if (!Array.isArray(fm.sources)) {
    out.add("sources-shape", path, `sources must be a list, not ${show(fm.sources)}`);
    return { ids, citations };
  }
  const duplicates = new Set<string>();
  fm.sources.forEach((entry: unknown, n) => {
    const field = `sources[${n}]`;
    if (!isMapping(entry)) {
      out.add("sources-shape", path, `${field} must be a mapping with a resource`);
      return;
    }
    const hasResource = isText(entry.resource);
    if (!hasResource) out.add("sources-shape", path, `${field} has no resource`);
    for (const key of ["title", "author"]) {
      if (entry[key] !== undefined && typeof entry[key] !== "string") out.add("sources-shape", path, `${field}.${key} must be a string`);
    }
    if (entry.usage_count !== undefined && !(Number.isInteger(entry.usage_count) && (entry.usage_count as number) >= 0)) {
      out.add("sources-shape", path, `${field}.usage_count must be a whole number of zero or more`);
    }
    checkTimestamp(out, path, `${field}.last_modified`, entry.last_modified);
    checkUsageWindow(out, path, `${field}.usage_window`, entry.usage_window);

    if (entry.id === undefined) {
      out.add("source-id", path, `${field} has no id; every source needs one so it can have a sources/<id>.md concept`);
      return;
    }
    if (typeof entry.id !== "string" || !SOURCE_ID.test(entry.id)) {
      out.add("source-id", path, `${field}.id ${show(entry.id)} must be letters, digits, dots, hyphens or underscores`);
      return;
    }
    if (ids.has(entry.id)) {
      if (!duplicates.has(entry.id)) out.add("source-id-duplicate", path, `source id ${entry.id} appears more than once`);
      duplicates.add(entry.id);
      return;
    }
    ids.add(entry.id);
    if (hasResource) citations.push({ path, id: entry.id, resource: entry.resource as string });
  });
  return { ids, citations };
}

function checkLinks(out: Collector, bundle: Bundle, file: ParsedFile, stripped: string): void {
  for (const link of links(stripped)) {
    // External (any scheme), protocol-relative and same-page links are not the bundle's to check.
    const target = resolveLink(file.path, link.target);
    if (target.kind === "external") continue;
    const line = file.bodyLine - 1 + lineAt(stripped, link.index);
    if (target.kind === "outside") {
      out.add("link-broken", file.path, `link ${link.target} points outside the bundle`, line);
      continue;
    }
    if (!bundle.paths.has(target.path)) out.add("link-broken", file.path, `link ${link.target} resolves to ${target.path || "/"}, which does not exist`, line);
  }
}

function checkConcept(out: Collector, file: ParsedFile, now: Date, stripped: string): Citation[] {
  const { path } = file;
  if (!file.hasFrontmatter) {
    out.add("frontmatter-missing", path, "no frontmatter; a concept starts with a --- block that holds at least type");
    return [];
  }
  const fm = file.frontmatter;
  if (!fm) {
    out.add("frontmatter-invalid", path, file.frontmatterError?.message ?? "the frontmatter could not be read", file.frontmatterError?.line);
    return [];
  }
  if (!isText(fm.type)) {
    const why = fm.type === undefined ? "no type" : `type is ${show(fm.type)}`;
    out.add("type-missing", path, `${why}; every concept needs a non-empty string type`);
  }
  checkFields(out, file, fm);
  checkGenerated(out, path, fm.generated);
  if (fm.stale_after === undefined) out.add("provenance", path, "no stale_after; say when this should be checked again");
  else if (isTimestamp(fm.stale_after) && now.getTime() >= Date.parse(fm.stale_after)) {
    out.add("stale", path, `stale since ${fm.stale_after}; check it against its sources and move stale_after on`);
  }
  checkVerified(out, path, fm.verified);

  const { ids, citations } = checkSources(out, path, fm);
  for (const note of footnotes(stripped)) {
    if (!ids.has(note.label)) {
      out.add("footnote-source", path, `footnote [^${note.label}] names no source in this concept's sources`, file.bodyLine - 1 + lineAt(stripped, note.index));
    }
  }
  return citations;
}

function checkIndex(out: Collector, file: ParsedFile, stripped: string): string | null {
  const { path } = file;
  let okfVersion: string | null = null;
  if (file.isRoot) {
    const fm = file.frontmatter;
    if (file.frontmatterError) {
      out.add("frontmatter-invalid", path, file.frontmatterError.message, file.frontmatterError.line);
    } else if (!fm || fm.okf_version === undefined) {
      out.add("okf-version-missing", path, 'the root index.md declares no okf_version; add okf_version: "0.2" as its only frontmatter');
    } else {
      const extra = Object.keys(fm).filter((k) => k !== "okf_version");
      if (extra.length) out.add("index-frontmatter", path, `the root index.md may carry okf_version only, not ${extra.join(", ")}`);
      if (fm.okf_version !== "0.2") {
        out.add("okf-version", path, `okf_version is ${show(fm.okf_version)}; write the string "0.2", quoted`);
      }
      if (typeof fm.okf_version === "string") okfVersion = fm.okf_version;
    }
  } else if (file.hasFrontmatter) {
    out.add("index-frontmatter", path, "a folder index.md has no frontmatter; only the root index.md may carry okf_version");
  }
  if (headings(stripped).length === 0) {
    out.add("index-structure", path, "no heading; an index.md groups its entries under one or more headings");
  }
  return okfVersion;
}

function checkLog(out: Collector, file: ParsedFile, stripped: string): void {
  const { path } = file;
  if (file.hasFrontmatter) out.add("log-frontmatter", path, "log.md has no frontmatter");
  let previous: string | null = null;
  for (const h of headings(stripped)) {
    if (h.level !== 2) continue;
    const line = file.bodyLine - 1 + h.line;
    const m = DATE.exec(h.text);
    if (!m || !realDate(m[1] ?? "", m[2] ?? "", m[3] ?? "")) {
      out.add("log-date-heading", path, `heading "${h.text}" is not a date; date headings are YYYY-MM-DD and nothing else`, line);
      continue;
    }
    if (previous !== null && h.text >= previous) {
      const why = h.text === previous ? `repeats ${previous}; group a date's entries under one heading` : `comes after ${previous}; the log runs newest first`;
      out.add("log-order", path, `${h.text} ${why}`, line);
    }
    previous = h.text;
  }
}

/** "https://a2ui.org" and "https://a2ui.org/" are one resource; anything that is not a URL compares as written. */
function sameResource(a: string, b: string): boolean {
  if (a === b) return true;
  try {
    return new URL(a).href === new URL(b).href;
  } catch {
    return false;
  }
}

/** Bundle-level source rules: one id, one resource, one sources/<id>.md concept. */
function checkCitations(out: Collector, bundle: Bundle, citations: Citation[]): void {
  const concepts = new Map(bundle.files.filter((f) => f.kind === "concept").map((f) => [f.path, f]));
  const canonical = new Map<string, Citation>();
  for (const [path, file] of concepts) {
    const m = /^sources\/([^/]+)\.md$/.exec(path);
    if (m?.[1] && isText(file.frontmatter?.resource)) canonical.set(m[1], { path, id: m[1], resource: file.frontmatter.resource });
  }
  const seen = new Map<string, Citation>();
  for (const c of citations) {
    const record = canonical.get(c.id) ?? seen.get(c.id);
    if (!record) seen.set(c.id, c);
    else if (!sameResource(record.resource, c.resource)) {
      out.add("source-conflict", c.path, `source ${c.id} is ${c.resource} here but ${record.resource} in ${record.path}`);
    }
    if (!concepts.has(`sources/${c.id}.md`)) {
      out.add("source-concept", c.path, `source ${c.id} has no concept at sources/${c.id}.md`);
    }
  }
}

/** The root, and every folder that holds markdown at any depth, needs an index.md. */
function checkIndexes(out: Collector, bundle: Bundle): void {
  const withMarkdown = new Set<string>([""]);
  for (const f of bundle.files) {
    let dir = posix.dirname(f.path);
    while (dir !== ".") {
      withMarkdown.add(dir);
      dir = posix.dirname(dir);
    }
  }
  for (const dir of bundle.directories) {
    if (withMarkdown.has(dir) && !bundle.paths.has(dir ? `${dir}/index.md` : "index.md")) {
      out.add("index-missing", dir || ".", `${dir ? `${dir}/` : "the bundle root "}has no index.md`);
    }
  }
}

/** Applies every rule in RULES to a loaded bundle. */
export function checkBundle(bundle: Bundle, options: CheckOptions = {}): CheckReport {
  const now = options.now ?? new Date();
  const out = new Collector();
  const citations: Citation[] = [];
  let okfVersion: string | null = null;

  for (const file of bundle.files) {
    if (!file.utf8) out.add("utf8", file.path, "the file is not valid UTF-8");
    const stripped = stripCode(file.body);
    if (file.kind === "concept") citations.push(...checkConcept(out, file, now, stripped));
    else if (file.kind === "index") {
      const version = checkIndex(out, file, stripped);
      if (file.isRoot) okfVersion = version;
    } else checkLog(out, file, stripped);
    checkLinks(out, bundle, file, stripped);
  }
  checkCitations(out, bundle, citations);
  checkIndexes(out, bundle);

  const issues = out.issues.sort(
    (a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0) || (a.line ?? 0) - (b.line ?? 0) || (a.rule < b.rule ? -1 : a.rule > b.rule ? 1 : 0),
  );
  const errors = issues.filter((i) => i.severity === "error");
  const concepts = bundle.files.filter((f) => f.kind === "concept").length;
  return {
    root: bundle.root,
    okfVersion,
    counts: {
      files: bundle.files.length,
      concepts,
      reserved: bundle.files.length - concepts,
      directories: bundle.directories.length,
      errors: errors.length,
      warnings: issues.length - errors.length,
    },
    issues,
    ok: errors.length === 0,
    conformant: !errors.some((i) => i.basis === "conformance"),
  };
}

/** Loads the bundle at `root` and checks it. Rejects with BundleNotFoundError when root is not a directory. */
export async function checkBundleAt(root: string, options: CheckOptions = {}): Promise<CheckReport> {
  return checkBundle(await loadBundle(root), options);
}
