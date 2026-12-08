// Vendored from ryanhelms/mcp-app-developer src/server/okf/index.ts (mcpapp-developer 0.1.0), copied 2026-12-08.
// The OKF 0.2 engine: load, parse and check a knowledge bundle, and read it:
// concepts, layers, search and the build-time search index.
//
// One source, three consumers: the MCP server's tools, scripts/okf-check.mjs,
// and build.mjs, which writes dist/kb-index.json with buildIndexFile. The
// scripts import the dist/okf.mjs bundle built from this file.
export { RULES, type Rule, type RuleBasis, type RuleId, type Severity } from "./rules.js";
export { parseFile, kindOf } from "./parse.js";
export { loadBundle, BundleNotFoundError } from "./load.js";
export { checkBundle, checkBundleAt } from "./check.js";
export { formatReport, type FormatOptions } from "./format.js";
export type { Bundle, CheckOptions, CheckReport, FileKind, Issue, ParsedFile } from "./types.js";
export { conceptsOf, type Concept, type Origin, type ProvenanceEvent, type SourceRef } from "./concepts.js";
export { tokenize, normalizePhrase } from "./terms.js";
export { INDEX_FORMAT, SearchEngine, buildSearchIndex, parseSearchIndex, serializeSearchIndex, type SearchIndexData } from "./search.js";
export {
  Library,
  buildIndexFile,
  normalizeId,
  openLibrary,
  staleness,
  type Folder,
  type IndexState,
  type LayerSpec,
  type SearchHit,
  type SearchOptions,
  type SearchResult,
  type SourceEntry,
  type Staleness,
} from "./library.js";

/** The OKF version this engine checks against. */
export const OKF_VERSION = "0.2";
