// Vendored from ryanhelms/mcp-app-developer src/server/kb/files.ts (mcpapp-developer 0.1.0), copied 2026-12-08.
// The text of the files the write tools produce: concept files, index.md
// entries and log.md entries. Pure functions over strings; writer.ts reads and
// writes the disk.
import { posix } from "node:path";

import { Document, type ToStringOptions, isMap, isSeq, parseDocument } from "yaml";

import { headings, links, resolveLink, stripCode } from "../okf/markdown.js";

/** New YAML is written with every string quoted, so no reader guesses a timestamp's type. */
const YAML_OUT: ToStringOptions = { defaultStringType: "QUOTE_DOUBLE", defaultKeyType: "PLAIN", lineWidth: 0, flowCollectionPadding: false };

const OPEN = /^---[ \t]*$/;

/** One concept file, split: its frontmatter as an editable YAML document, and its body exactly as written. */
export interface ConceptText {
  doc: Document;
  /** Everything after the closing --- line, LF line endings. */
  body: string;
}

/** Splits a concept file. Null when it has no closed, parseable frontmatter mapping. */
export function splitConcept(text: string): ConceptText | null {
  const lines = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n");
  if (!OPEN.test(lines[0] ?? "")) return null;
  const close = lines.findIndex((line, i) => i > 0 && OPEN.test(line));
  if (close < 0) return null;
  const parsed = parseDocument(lines.slice(1, close).join("\n"), { schema: "core", uniqueKeys: true });
  if (parsed.errors.length || !(parsed.contents === null || isMap(parsed.contents))) return null;
  const doc: Document = parsed.contents === null ? new Document({}, { schema: "core" }) : parsed;
  return { doc, body: lines.slice(close + 1).join("\n") };
}

/** A new frontmatter document from plain values, keys in the order given. */
export function newFrontmatter(fields: Record<string, unknown>): Document {
  const clean = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined));
  return new Document(clean, { schema: "core" });
}

/** A body as the bundle writes one: no leading blank lines, one final newline. */
export const tidyBody = (body: string): string => `${body.replace(/\r\n?/g, "\n").replace(/^\n+/, "").trimEnd()}\n`;

/** The file: frontmatter, then the body. A body from splitConcept keeps its own leading blank line. */
export function joinConcept(doc: Document, body: string, options: { keepBody?: boolean } = {}): string {
  const fm = doc.toString(YAML_OUT);
  return options.keepBody ? `---\n${fm}---\n${body}` : `---\n${fm}---\n\n${tidyBody(body)}`;
}

/** Appends a { by, at } event to `verified`, turning a single mapping into a list. */
export function addVerified(doc: Document, event: { by: string; at: string }): void {
  const current = doc.get("verified", true);
  const node = doc.createNode(event);
  if (isSeq(current)) current.add(node);
  else if (isMap(current)) doc.set("verified", doc.createNode([current.toJSON(), event]));
  else doc.set("verified", doc.createNode([event]));
}

/** Adds { id, resource, title } to `sources` unless an entry with that id is there. Returns whether it added one. */
export function addSourceRef(doc: Document, ref: { id: string; resource: string; title: string }): boolean {
  const current = doc.get("sources", true);
  if (isSeq(current)) {
    const has = current.items.some((item) => isMap(item) && String(item.get("id")) === ref.id);
    if (has) return false;
    current.add(doc.createNode(ref));
    return true;
  }
  doc.set("sources", doc.createNode([ref]));
  return true;
}

/** Text safe inside a markdown link's [brackets], on one line. */
export const linkText = (s: string): string => s.replace(/\s+/g, " ").trim().replace(/([\\[\]])/g, "\\$1");

/** Free text on one line, with nothing a reader would take for a link or a footnote. */
export const oneLine = (s: string): string => s.replace(/\s+/g, " ").trim().replace(/([\\[\]])/g, "\\$1");

/** "sources" → "Sources", "ag-ui" → "Ag ui": a heading for a folder nobody named. */
export const folderTitle = (folder: string): string => {
  const name = posix.basename(folder).replace(/[-_]+/g, " ").trim();
  return name ? name.charAt(0).toUpperCase() + name.slice(1) : "Knowledge";
};

/** The first heading of a markdown file, outside code. */
export function firstHeading(markdown: string): string | null {
  return headings(stripCode(markdown))[0]?.text ?? null;
}

const LIST_ENTRY = /^(\s*[-*+]\s+)\[(?:[^[\]\\]|\\.)*\]\(([^)\s]+)\)/;

/** Whether any link in `index` (at bundle path `from`) resolves to `target`. */
function linksTo(index: string, from: string, targets: readonly string[]): boolean {
  return links(stripCode(index)).some((l) => {
    const t = resolveLink(from, l.target);
    return t.kind === "inside" && targets.includes(t.path);
  });
}

/** Adds a line to the end of an index, after the last entry, keeping one final newline. */
function appendLine(text: string, line: string): string {
  const trimmed = text.trimEnd();
  const last = trimmed.slice(trimmed.lastIndexOf("\n") + 1);
  return `${trimmed}${/^\s*[-*+]\s/.test(last) ? "\n" : "\n\n"}${line}\n`;
}

/**
 * The index.md at `indexPath` with an entry for the concept at `conceptPath`:
 * the existing entry line is replaced when its words changed, a link elsewhere
 * in the text counts as listed, and otherwise the entry is added at the end.
 * Returns null when the text needs no change.
 */
export function withConceptEntry(index: string, indexPath: string, conceptPath: string, title: string, description: string): string | null {
  const entry = `- [${linkText(title)}](/${conceptPath})${description.trim() ? ` — ${oneLine(description)}` : ""}`;
  const lines = index.split("\n");
  const stripped = stripCode(index).split("\n");
  for (const [i, line] of lines.entries()) {
    const m = LIST_ENTRY.exec(stripped[i] ?? "");
    if (!m?.[2]) continue;
    const t = resolveLink(indexPath, m[2]);
    if (t.kind !== "inside" || t.path !== conceptPath) continue;
    // Keep the entry's own indentation and bullet; replace the words.
    const replaced = `${m[1]}${entry.slice(2)}`;
    if (line === replaced) return null;
    lines[i] = replaced;
    return lines.join("\n");
  }
  if (linksTo(index, indexPath, [conceptPath])) return null;
  return appendLine(index, entry);
}

/** The index at `indexPath` with an entry for the folder `folder`, or null when it links to it already. */
export function withFolderEntry(index: string, indexPath: string, folder: string, title: string): string | null {
  if (linksTo(index, indexPath, [`${folder}/index.md`, folder])) return null;
  return appendLine(index, `- [${linkText(title)}](/${folder}/index.md)`);
}

/** A new root index.md for an overlay, which OKF 0.2 asks to declare its version. */
export function newRootIndex(kind: "overlay" | "write-root"): string {
  const about =
    kind === "overlay"
      ? "Concepts written on this machine by the mcp-apps-kb server's write tools. Reads merge them over the shipped bundle and mark them local. They reach the shipped bundle only through kb_promote and a pull request."
      : "Concepts written by the mcp-apps-kb server's write tools.";
  return `---\nokf_version: "0.2"\n---\n\n# MCP Apps knowledge${kind === "overlay" ? ", local overlay" : ""}\n\n${about}\n\n## Folders\n`;
}

const DATE_HEADING = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * log.md with `entries` added under the `## date` heading, newest first: the
 * entries go first under that date's heading when there is one, and a new
 * heading goes above the first older date otherwise, so the log stays in
 * OKF 0.2 §9 order whatever it held.
 */
export function withLogEntries(log: string | null, date: string, entries: readonly string[]): string {
  if (log === null) return `# Change log\n\n## ${date}\n\n${entries.join("\n")}\n`;
  const text = log.replace(/\r\n?/g, "\n");
  const lines = text.split("\n");
  const dated = headings(stripCode(text)).filter((h) => h.level === 2 && DATE_HEADING.test(h.text));
  const at = dated.find((h) => h.text <= date);
  if (at && at.text === date) {
    let i = at.line; // the line after the heading, 0-based
    while (i < lines.length && lines[i]?.trim() === "") i += 1;
    lines.splice(i, 0, ...(i === at.line ? ["", ...entries] : entries));
    const out = lines.join("\n");
    return out.endsWith("\n") ? out : `${out}\n`;
  }
  if (at) {
    lines.splice(at.line - 1, 0, `## ${date}`, "", ...entries, "");
    return lines.join("\n");
  }
  return `${text.trimEnd()}\n\n## ${date}\n\n${entries.join("\n")}\n`;
}
