// Vendored from ryanhelms/mcp-app-developer src/server/kb/answer.ts (mcpapp-developer 0.1.0), copied 2026-12-08.
// Text answers for the model, held to the kit's budgets: 8 KB for a list,
// 32 KB for one record. An answer that does not fit is cut, and says where and
// how to get the rest; nothing is dropped silently.
import { BUDGET_BYTES, DETAIL_BUDGET_BYTES } from "@ryanhelms/mcp-kit/compaction";

import { type Concept, type Library, staleness } from "../okf/index.js";

/** A list answer: search hits, folders, sources, lint findings. */
export const LIST_BUDGET = BUDGET_BYTES;
/** One concept's answer: kb_read, and the concept kb_example, kb_recipe and kb_diagnose show. */
export const DETAIL_BUDGET = DETAIL_BUDGET_BYTES;

export const bytes = (s: string): number => Buffer.byteLength(s, "utf8");
const kb = (n: number): string => `${Math.round(n / 1024)} KB`;
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
export { plural };

/** Shortens free text to `max` characters on a word boundary, marking the cut with "…". */
export function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${space > max / 2 ? cut.slice(0, space) : cut}…`;
}

/** The longest prefix of `text` that is at most `limit` bytes, never splitting a character. */
function prefixWithin(text: string, limit: number): string {
  let used = 0;
  let end = 0;
  for (const ch of text) {
    const b = bytes(ch);
    if (used + b > limit) break;
    used += b;
    end += ch.length;
  }
  return text.slice(0, end);
}

export interface RowsOptions {
  budget: number;
  /** What a row is, plural: "concepts", "sources". */
  noun: string;
  /** How to see what was cut: "Narrow it with filter." */
  hint?: string;
  /** Lines after the rows, kept whatever is cut. */
  tail?: string[];
}

/** The head, then as many whole rows as fit the budget, then the tail; a cut says how many rows it kept. */
export function fitRows(head: string[], rows: string[], options: RowsOptions): string {
  const tail = options.tail ?? [];
  const full = [...head, ...rows, ...tail].join("\n");
  if (bytes(full) <= options.budget) return full;

  const notice = (shown: number): string =>
    `Cut to fit the ${kb(options.budget)} answer budget: showing ${shown} of ${rows.length} ${options.noun}.${options.hint ? ` ${options.hint}` : ""}`;
  const reserve = bytes(notice(rows.length)) + bytes(tail.join("\n")) + 2;
  let used = bytes(head.join("\n"));
  const kept: string[] = [];
  for (const row of rows) {
    const b = bytes(row) + 1;
    if (used + b + reserve > options.budget) break;
    kept.push(row);
    used += b;
  }
  return [...head, ...kept, ...tail, notice(kept.length)].join("\n");
}

export interface BodyOptions {
  budget: number;
  /** The concept the body is from, for the "read on" call. */
  id: string;
  /** 1-based body line to start from. */
  fromLine: number;
}

/** Which body lines a page shows: what the text answer carries, and what the view draws as data. */
export interface BodyPage {
  /** 1-based first body line shown. */
  fromLine: number;
  /** The last line shown; 0 when fromLine is past the end. */
  toLine: number;
  totalLines: number;
  /** The markdown of the lines shown. */
  text: string;
  /** The line to read on from when the page was cut, else null. */
  nextFromLine: number | null;
}

/**
 * The head, a blank line, then the body from `fromLine`, cut at a line boundary
 * when it does not fit. The cut names the line to read on from with kb_read.
 * Returns the text and the page it shows, so a view draws the same lines.
 */
export function pageBody(head: string[], body: string, options: BodyOptions): { text: string; page: BodyPage } {
  // Line numbers count from the first non-blank line, the same on every page.
  const lines = body.replace(/^\n+/, "").replace(/\n+$/, "").split("\n");
  const start = Math.max(1, options.fromLine);
  const page = (toLine: number, shown: string[], nextFromLine: number | null): BodyPage => ({ fromLine: start, toLine, totalLines: lines.length, text: shown.join("\n"), nextFromLine });
  if (start > lines.length) {
    return { text: [...head, "", `The body has ${plural(lines.length, "line")}; from_line ${start} is past its end.`].join("\n"), page: page(0, [], null) };
  }

  const rest = lines.slice(start - 1);
  const full = [...head, "", ...rest].join("\n");
  if (bytes(full) <= options.budget) return { text: full, page: page(lines.length, rest, null) };

  const notice = (last: number): string =>
    `Cut to fit the ${kb(options.budget)} answer budget at body line ${last} of ${lines.length}. Read on with kb_read(id: "${options.id}", from_line: ${last + 1}).`;
  const reserve = bytes(notice(lines.length)) + 2;
  let used = bytes(head.join("\n")) + 1;
  const kept: string[] = [];
  for (const line of rest) {
    const b = bytes(line) + 1;
    if (used + b + reserve > options.budget) break;
    kept.push(line);
    used += b;
  }
  if (kept.length === 0) {
    // One line longer than the whole budget: show what fits of it, and move on past it.
    kept.push(`${prefixWithin(rest[0] ?? "", Math.max(0, options.budget - used - reserve - 16))} [line cut short]`);
  }
  const last = start - 1 + kept.length;
  return { text: [...head, "", ...kept, notice(last)].join("\n"), page: page(last, kept, last + 1) };
}

/** The text of {@link pageBody}. */
export function fitBody(head: string[], body: string, options: BodyOptions): string {
  return pageBody(head, body, options).text;
}

/** "fresh to 2027-01-26", "STALE since 2027-01-26" or "no stale_after". */
export function freshness(concept: Concept, now: Date): string {
  const s = staleness(concept, now);
  if (s.state === "fresh") return `fresh to ${s.date}`;
  if (s.state === "stale") return `STALE since ${s.date}`;
  return "no stale_after";
}

/**
 * The one-line badge every answer gives a concept: type, status, staleness,
 * and whether a person verified it. `origin: "always"` names shipped as well as local.
 */
export function badge(concept: Concept, now: Date, origin: "always" | "local" = "local"): string {
  const parts = [concept.type || "untyped", concept.status ?? "no status", freshness(concept, now)];
  const verified = concept.verified.at(-1);
  if (verified) parts.push(`verified ${verified.at.slice(0, 10)}`);
  if (origin === "always" || concept.origin === "local") parts.push(concept.origin);
  return parts.join(" · ");
}

/** "id — title", the way every answer names a concept. */
export const named = (c: Concept): string => `${c.id} — ${c.title}`;

/** Up to `max` ids, then "and N more". */
export function idList(concepts: readonly Concept[], max: number): string {
  const shown = concepts.slice(0, max).map((c) => c.id);
  return concepts.length > max ? `${shown.join(", ")}, and ${concepts.length - max} more` : shown.join(", ");
}

export interface ConceptAnswerOptions {
  now: Date;
  fromLine?: number | undefined;
  /** Lines before the concept, such as which search found it. */
  before?: string[];
}

/**
 * One concept with its provenance, sources and backlinks, then its body: what
 * kb_read returns, and what kb_example, kb_recipe and kb_diagnose show for
 * their best match. Metadata comes first, so a cut only ever shortens the body.
 * Returns the text and the body page it shows (for the view's data).
 */
export function conceptPage(lib: Library, c: Concept, options: ConceptAnswerOptions): { text: string; page: BodyPage } {
  const fromLine = options.fromLine ?? 1;
  const head = [...(options.before ?? []), `# ${named(c)}`, badge(c, options.now, "always")];
  if (fromLine > 1) {
    head.push(`Body from line ${fromLine}. Provenance, sources and backlinks are on the first page.`);
    return pageBody(head, c.body, { budget: DETAIL_BUDGET, id: c.id, fromLine });
  }

  const g = c.generated;
  const verified = c.verified.length
    ? c.verified.map((v) => `Verified by ${v.by} at ${v.at}.`).join(" ")
    : "Not verified by a person.";
  head.push(`${g ? `Generated by ${g.by} at ${g.at}.` : "No generated record."} ${verified}`);
  if (c.description) head.push(`Summary: ${c.description}`);
  if (c.tags.length) head.push(`Tags: ${c.tags.join(", ")}`);
  if (c.resource) head.push(`Resource: ${c.resource}${c.lastModified ? ` (last modified ${c.lastModified})` : ""}`);
  if (c.sources.length) {
    head.push(`Sources (${c.sources.length}):`);
    for (const s of c.sources) head.push(`- ${s.id}: ${s.title ?? "untitled"}${s.resource ? ` <${s.resource}>` : ""}`);
  }
  const back = lib.backlinks(c.id);
  if (back.length) head.push(`Backlinks (${back.length}): ${idList(back, 60)}`);
  const m = /^sources\/([^/]+)$/.exec(c.id);
  if (m?.[1]) {
    const citing = lib.citedBy(m[1]);
    head.push(citing.length ? `Cited by (${citing.length}): ${idList(citing, 60)}` : "Cited by no concept.");
  }
  return pageBody(head, c.body, { budget: DETAIL_BUDGET, id: c.id, fromLine });
}

/** The text of {@link conceptPage}. */
export function conceptAnswer(lib: Library, c: Concept, options: ConceptAnswerOptions): string {
  return conceptPage(lib, c, options).text;
}
