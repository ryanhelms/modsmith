// Vendored from ryanhelms/mcp-app-developer src/server/okf/types.ts (mcpapp-developer 0.1.0), copied 2026-12-08.
import type { RuleBasis, RuleId, Severity } from "./rules.js";

/** What a markdown file is, by name alone (OKF 0.2 §3.1). */
export type FileKind = "concept" | "index" | "log";

export interface Issue {
  rule: RuleId;
  severity: Severity;
  basis: RuleBasis;
  /** Bundle-relative, forward slashes; a folder for index-missing. */
  path: string;
  /** 1-based line in the file, when the issue has one. */
  line?: number;
  message: string;
}

/** One markdown file after parsing. Parse problems are recorded here, never thrown; check.ts turns them into issues. */
export interface ParsedFile {
  /** Bundle-relative path with forward slashes, for example "spec/lifecycle.md". */
  path: string;
  /** The concept ID: the path without ".md" (OKF 0.2 §2). */
  id: string;
  kind: FileKind;
  /** True for the bundle-root index.md. */
  isRoot: boolean;
  /** False when the bytes are not valid UTF-8; the text is then decoded with replacement characters. */
  utf8: boolean;
  /** sha256 hex of the file's bytes, so two layers' copies of one file can be told apart. */
  digest: string;
  /** Whether the file opens with a --- frontmatter line, whether or not the block parses. */
  hasFrontmatter: boolean;
  /** The frontmatter mapping; null when absent or unparseable. An empty block is {}. */
  frontmatter: Record<string, unknown> | null;
  /** Why the frontmatter block could not be read, when it could not. */
  frontmatterError: { message: string; line: number } | null;
  /** The text after the frontmatter, BOM removed and line endings normalised to LF. */
  body: string;
  /** 1-based line on which the body starts. */
  bodyLine: number;
}

export interface Bundle {
  /** Absolute path of the bundle root. */
  root: string;
  /** Every markdown file, sorted by path. */
  files: ParsedFile[];
  /** Bundle-relative folders, "" for the root, sorted. */
  directories: string[];
  /** Every bundle-relative path that exists, files and folders, for link checks. */
  paths: Set<string>;
  /** "sha256:<hex>" over every markdown file's path and bytes; see load.ts. */
  digest: string;
}

export interface CheckOptions {
  /** The clock for staleness. Defaults to the current time. */
  now?: Date;
}

export interface CheckReport {
  root: string;
  /** The root index.md's okf_version when it is a string, else null. */
  okfVersion: string | null;
  counts: {
    files: number;
    concepts: number;
    reserved: number;
    directories: number;
    errors: number;
    warnings: number;
  };
  /** Sorted by path, then line, then rule. */
  issues: Issue[];
  /** No errors of any basis. This is what the CI gate reads. */
  ok: boolean;
  /** No conformance errors: the bundle is OKF 0.2 conformant (§11). */
  conformant: boolean;
}
