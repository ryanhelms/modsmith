// Vendored from ryanhelms/mcp-app-developer src/server/okf/parse.ts (mcpapp-developer 0.1.0), copied 2026-12-08.
import { createHash } from "node:crypto";

import { parseDocument } from "yaml";

import type { FileKind, ParsedFile } from "./types.js";

/** What a file is from its name alone: index.md and log.md are reserved at every level (OKF 0.2 §3.1). */
export function kindOf(path: string): FileKind {
  const name = path.slice(path.lastIndexOf("/") + 1);
  if (name === "index.md") return "index";
  if (name === "log.md") return "log";
  return "concept";
}

const OPEN = /^---[ \t]*$/;

/**
 * Splits and parses one markdown file. Never throws: a file that cannot be read
 * as OKF is still a ParsedFile, with the reason recorded for check.ts.
 *
 * YAML is read with the core schema, which has no timestamp type. Every value
 * stays a string or a number, so the check sees "2026-10-28T12:00:00" exactly as
 * written and can tell it lacks a UTC offset (OKF 0.2 §5), instead of being
 * handed a Date that has already guessed one.
 */
export function parseFile(path: string, bytes: Uint8Array): ParsedFile {
  let text: string;
  let utf8 = true;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    utf8 = false;
    text = new TextDecoder("utf-8").decode(bytes);
  }
  text = text.replace(/^﻿/, "").replace(/\r\n?/g, "\n");

  const base = {
    path,
    id: path.replace(/\.md$/, ""),
    kind: kindOf(path),
    isRoot: path === "index.md",
    utf8,
    digest: createHash("sha256").update(bytes).digest("hex"),
  };

  const lines = text.split("\n");
  if (!OPEN.test(lines[0] ?? "")) {
    return { ...base, hasFrontmatter: false, frontmatter: null, frontmatterError: null, body: text, bodyLine: 1 };
  }

  const close = lines.findIndex((line, i) => i > 0 && OPEN.test(line));
  if (close < 0) {
    return {
      ...base,
      hasFrontmatter: true,
      frontmatter: null,
      frontmatterError: { message: "the frontmatter block has no closing --- line", line: 1 },
      body: lines.slice(1).join("\n"),
      bodyLine: 2,
    };
  }

  const body = lines.slice(close + 1).join("\n");
  const bodyLine = close + 2;
  const doc = parseDocument(lines.slice(1, close).join("\n"), { schema: "core", uniqueKeys: true });
  const error = doc.errors[0];
  if (error) {
    const line = 1 + (error.linePos?.[0]?.line ?? 1);
    const message = `the frontmatter is not valid YAML: ${error.message.split("\n")[0]?.replace(/ at line \d+, column \d+:?$/, "")}`;
    return { ...base, hasFrontmatter: true, frontmatter: null, frontmatterError: { message, line }, body, bodyLine };
  }

  const value: unknown = doc.toJS({ maxAliasCount: 100 });
  if (value === null || value === undefined) {
    return { ...base, hasFrontmatter: true, frontmatter: {}, frontmatterError: null, body, bodyLine };
  }
  if (typeof value !== "object" || Array.isArray(value)) {
    const what = Array.isArray(value) ? "a list" : `a ${typeof value}`;
    return {
      ...base,
      hasFrontmatter: true,
      frontmatter: null,
      frontmatterError: { message: `the frontmatter is ${what}, not a mapping of keys to values`, line: 2 },
      body,
      bodyLine,
    };
  }
  return { ...base, hasFrontmatter: true, frontmatter: value as Record<string, unknown>, frontmatterError: null, body, bodyLine };
}
