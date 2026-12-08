// Vendored from ryanhelms/mcp-app-developer src/server/okf/markdown.ts (mcpapp-developer 0.1.0), copied 2026-12-08.
// The little markdown reading the check needs: headings, links and footnote
// labels, with code ignored. Not a markdown parser; it reads CommonMark's ATX
// headings, inline links, reference definitions and footnote labels, which is
// what OKF bundles use.
import { posix } from "node:path";

/** Replaces every character except newlines with a space, so offsets and line numbers survive. */
const blank = (s: string): string => s.replace(/[^\n]/g, " ");

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;

/**
 * Blanks fenced code blocks and inline code spans. A link or footnote shown as
 * an example in code is not a link or a footnote.
 */
export function stripCode(markdown: string): string {
  const out: string[] = [];
  let fence: { char: string; length: number } | null = null;
  for (const line of markdown.split("\n")) {
    if (fence) {
      const close = FENCE_CLOSE.exec(line);
      const run = close?.[1];
      if (run && run[0] === fence.char && run.length >= fence.length) fence = null;
      out.push(blank(line));
      continue;
    }
    const open = FENCE_OPEN.exec(line);
    const run = open?.[1];
    // A backtick fence's info string may not itself contain a backtick.
    if (run && !(run[0] === "`" && (open[2] ?? "").includes("`"))) {
      fence = { char: run[0] ?? "`", length: run.length };
      out.push(blank(line));
      continue;
    }
    out.push(line);
  }
  return stripInlineCode(out.join("\n"));
}

/** Blanks code spans: a run of n backticks up to the next run of exactly n, within one paragraph. */
function stripInlineCode(text: string): string {
  const parts: string[] = [];
  let i = 0;
  let copied = 0;
  while (i < text.length) {
    if (text[i] !== "`") {
      i += 1;
      continue;
    }
    let j = i;
    while (text[j] === "`") j += 1;
    const run = j - i;
    const paragraphEnd = text.slice(j).search(/\n[ \t]*\n/);
    const limit = paragraphEnd < 0 ? text.length : j + paragraphEnd;
    let k = j;
    let close = -1;
    while (k < limit) {
      if (text[k] !== "`") {
        k += 1;
        continue;
      }
      let m = k;
      while (text[m] === "`") m += 1;
      if (m - k === run) {
        close = k;
        break;
      }
      k = m;
    }
    if (close < 0) {
      i = j;
      continue;
    }
    const end = close + run;
    parts.push(text.slice(copied, i), blank(text.slice(i, end)));
    copied = end;
    i = end;
  }
  parts.push(text.slice(copied));
  return parts.join("");
}

/** 1-based line of a character offset. */
export function lineAt(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i += 1) if (text.charCodeAt(i) === 10) line += 1;
  return line;
}

export interface Heading {
  level: number;
  text: string;
  /** 1-based, relative to the text given. */
  line: number;
}

const ATX = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;

/** ATX headings, outside code. Pass text already through stripCode. */
export function headings(stripped: string): Heading[] {
  const found: Heading[] = [];
  stripped.split("\n").forEach((line, index) => {
    const m = ATX.exec(line);
    if (m?.[1]) found.push({ level: m[1].length, text: (m[2] ?? "").trim(), line: index + 1 });
  });
  return found;
}

export interface LinkRef {
  target: string;
  /** Character offset in the text given. */
  index: number;
}

// [text](target "title") and ![alt](target). The text may hold one level of brackets.
const INLINE_LINK =
  /!?\[(?:[^[\]\\]|\\.|\[[^\]]*\])*\]\(\s*(<[^>\n]*>|[^\s()]+(?:\([^\s()]*\)[^\s()]*)*)(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\)/g;
// [label]: target, but not a footnote definition [^label]: text.
const REFERENCE_DEFINITION = /^ {0,3}\[(?!\^)[^\]\n]+\]:[ \t]*(<[^>\n]*>|\S+)/gm;

/** Link targets from inline links, images and reference definitions. Pass text already through stripCode. */
export function links(stripped: string): LinkRef[] {
  const found: LinkRef[] = [];
  for (const m of stripped.matchAll(INLINE_LINK)) if (m[1]) found.push({ target: m[1], index: m.index });
  for (const m of stripped.matchAll(REFERENCE_DEFINITION)) {
    if (m[1]) found.push({ target: m[1], index: m.index + m[0].length - m[1].length });
  }
  return found.sort((a, b) => a.index - b.index);
}

export interface FootnoteRef {
  label: string;
  index: number;
}

const FOOTNOTE = /\[\^([^\]\s]+)\]/g;

/** Every footnote label, in references and definitions alike. Pass text already through stripCode. */
export function footnotes(stripped: string): FootnoteRef[] {
  return [...stripped.matchAll(FOOTNOTE)].flatMap((m) => (m[1] ? [{ label: m[1], index: m.index }] : []));
}

/** Where one link points: outside the bundle's reach, above its root, or at a bundle-relative path ("" is the root). */
export type LinkTarget = { kind: "external" } | { kind: "outside" } | { kind: "inside"; path: string };

/**
 * Resolves a link target written in the file at `from` (bundle-relative). A
 * leading "/" is the bundle root; any scheme, a protocol-relative
 * URL and a same-page anchor are external. Shared by the link check and the
 * backlinks, so both read a link the same way.
 */
export function resolveLink(from: string, raw: string): LinkTarget {
  let target = raw.trim();
  if (target.startsWith("<") && target.endsWith(">")) target = target.slice(1, -1).trim();
  if (!target || target.startsWith("#") || target.startsWith("//") || /^[A-Za-z][A-Za-z0-9+.-]*:/.test(target)) return { kind: "external" };
  target = target.split("#")[0]?.split("?")[0] ?? "";
  if (!target) return { kind: "external" };
  try {
    target = decodeURIComponent(target);
  } catch {
    // Keep the raw target; a bad escape is just a path that will not resolve.
  }
  const dir = target.startsWith("/") ? "" : posix.dirname(from);
  const resolved = posix.normalize(posix.join(dir === "." ? "" : dir, target.replace(/^\/+/, "")));
  if (resolved === ".." || resolved.startsWith("../")) return { kind: "outside" };
  return { kind: "inside", path: resolved === "." ? "" : resolved.replace(/\/+$/, "") };
}
