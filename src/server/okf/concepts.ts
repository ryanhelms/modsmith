// Vendored from ryanhelms/mcp-app-developer src/server/okf/concepts.ts (mcpapp-developer 0.1.0), copied 2026-12-08.
import { posix } from "node:path";

import { headings, links, resolveLink, stripCode } from "./markdown.js";
import type { Bundle, ParsedFile } from "./types.js";

/**
 * Where a concept came from. "shipped" is the plugin's own bundle; "local" is a
 * layer merged over it, such as the overlay the write tools write. Reads show "local"
 * so nobody mistakes an unreviewed concept for a shipped one.
 */
export type Origin = "shipped" | "local";

/** A `generated` or `verified` event (OKF 0.2 §5.2), exactly as written. */
export interface ProvenanceEvent {
  by: string;
  at: string;
}

/** One entry of a concept's `sources` (OKF 0.2 §5.1). */
export interface SourceRef {
  id: string;
  resource: string | null;
  title: string | null;
}

/** One concept, read for answering questions rather than for checking. */
export interface Concept {
  /** The path without ".md" (OKF 0.2 §2), for example "spec/lifecycle". */
  id: string;
  /** Bundle-relative path of the file. */
  path: string;
  origin: Origin;
  /** Absolute root of the layer the file is in; resources read the file from here. */
  root: string;
  /** "" when the frontmatter has none; kb_check reports that. */
  type: string;
  /** The frontmatter title, else the id's last segment. */
  title: string;
  description: string;
  tags: string[];
  status: string | null;
  staleAfter: string | null;
  generated: ProvenanceEvent | null;
  verified: ProvenanceEvent[];
  sources: SourceRef[];
  /** A Reference concept's `resource`. */
  resource: string | null;
  lastModified: string | null;
  /** Ids of the concepts this one links to, in order, each once, never itself. */
  links: string[];
  /** ATX heading texts, outside code. */
  headings: string[];
  /** Markdown after the frontmatter, LF line endings. */
  body: string;
  /** sha256 hex of the file's bytes. */
  digest: string;
}

type Mapping = Record<string, unknown>;

const isMapping = (v: unknown): v is Mapping => typeof v === "object" && v !== null && !Array.isArray(v);

/** YAML's core schema leaves numbers as numbers; every field a reader shows is text. */
const text = (v: unknown): string | null => (typeof v === "string" ? v : typeof v === "number" || typeof v === "boolean" ? String(v) : null);

function event(v: unknown): ProvenanceEvent | null {
  if (!isMapping(v)) return null;
  const by = text(v.by);
  const at = text(v.at);
  return by && at ? { by, at } : null;
}

function sourcesOf(v: unknown): SourceRef[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((entry: unknown) => {
    if (!isMapping(entry)) return [];
    const id = text(entry.id);
    return id ? [{ id, resource: text(entry.resource), title: text(entry.title) }] : [];
  });
}

/** Ids of the concept files a body links to. Folder and index links are navigation, not references. */
function linkedIds(file: ParsedFile, stripped: string): string[] {
  const out: string[] = [];
  for (const link of links(stripped)) {
    const target = resolveLink(file.path, link.target);
    if (target.kind !== "inside" || !target.path.endsWith(".md")) continue;
    const name = posix.basename(target.path);
    if (name === "index.md" || name === "log.md") continue;
    const id = target.path.slice(0, -3);
    if (id !== file.id && !out.includes(id)) out.push(id);
  }
  return out;
}

/**
 * The concepts of a loaded bundle. A file whose frontmatter cannot be read is
 * left out: there is nothing to answer from, and kb_check names it.
 */
export function conceptsOf(bundle: Bundle, origin: Origin): Concept[] {
  return bundle.files.flatMap((file) => {
    const fm = file.frontmatter;
    if (file.kind !== "concept" || !fm) return [];
    const stripped = stripCode(file.body);
    const verified = Array.isArray(fm.verified) ? fm.verified.map(event) : [event(fm.verified)];
    return [
      {
        id: file.id,
        path: file.path,
        origin,
        root: bundle.root,
        type: text(fm.type)?.trim() ?? "",
        title: text(fm.title)?.trim() || posix.basename(file.id),
        description: text(fm.description)?.trim() ?? "",
        tags: Array.isArray(fm.tags) ? fm.tags.flatMap((t: unknown) => (typeof t === "string" ? [t] : [])) : [],
        status: text(fm.status),
        staleAfter: text(fm.stale_after),
        generated: event(fm.generated),
        verified: verified.filter((e): e is ProvenanceEvent => e !== null),
        sources: sourcesOf(fm.sources),
        resource: text(fm.resource),
        lastModified: text(fm.last_modified),
        links: linkedIds(file, stripped),
        headings: headings(stripped).map((h) => h.text),
        body: file.body,
        digest: file.digest,
      },
    ];
  });
}

const LIST_ENTRY = /^\s*[-*+]\s+\[[^\]]*\]\(([^)\s]+)\)\s*(?:[—–:-]+\s*)?(.*)$/;

/**
 * Folder descriptions from the index.md files: an entry such as
 * "- [Specification](/spec/index.md) — what the extension requires" describes
 * spec/. The first index to describe a folder wins.
 */
export function folderDescriptions(bundle: Bundle, into: Map<string, string> = new Map()): Map<string, string> {
  const folders = new Set(bundle.directories);
  for (const file of bundle.files) {
    if (file.kind !== "index") continue;
    // Match the code-stripped line, so an entry shown inside a code block is not
    // an entry; read the words from the raw line, so `code` in them survives.
    const raw = file.body.split("\n");
    const stripped = stripCode(file.body).split("\n");
    for (const [i, line] of raw.entries()) {
      if (!LIST_ENTRY.test(stripped[i] ?? "")) continue;
      const m = LIST_ENTRY.exec(line);
      if (!m?.[1] || !m[2]?.trim()) continue;
      const target = resolveLink(file.path, m[1]);
      if (target.kind !== "inside") continue;
      const folder = target.path.endsWith("/index.md") ? target.path.slice(0, -"/index.md".length) : folders.has(target.path) ? target.path : null;
      if (folder && !into.has(folder)) into.set(folder, m[2].trim());
    }
  }
  return into;
}
