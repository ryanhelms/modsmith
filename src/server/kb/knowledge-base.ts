// Vendored from ryanhelms/mcp-app-developer src/server/kb/knowledge-base.ts (mcpapp-developer 0.1.0), copied 2026-12-08.
import { readFile } from "node:fs/promises";

import { log } from "@ryanhelms/mcp-kit/util";

import { type LayerSpec, type Library, type Origin, type SearchIndexData, openLibrary, parseSearchIndex } from "../okf/index.js";

/** One layer as the server knows it: a folder, and where its build-time index is, if it has one. */
export interface LayerSource {
  origin: Origin;
  root: string;
  indexFile?: string | undefined;
  optional?: boolean | undefined;
}

/**
 * What every read tool and resource answers from. The library is opened on the
 * first call and kept; the write tools call invalidate() after a write so
 * the next read sees it, and add their overlay as a second, "local" layer.
 */
export interface KnowledgeBase {
  library(): Promise<Library>;
  invalidate(): void;
}

async function readIndex(file: string): Promise<SearchIndexData | null> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch {
    log.warn("no search index beside the server; built one in memory", { file });
    return null;
  }
  try {
    return parseSearchIndex(text);
  } catch (error) {
    log.warn("the search index beside the server is unreadable; built one in memory", { file, error: String(error) });
    return null;
  }
}

export function createKnowledgeBase(layers: readonly LayerSource[]): KnowledgeBase {
  let pending: Promise<Library> | null = null;

  async function open(): Promise<Library> {
    const specs: LayerSpec[] = [];
    for (const layer of layers) {
      specs.push({ origin: layer.origin, root: layer.root, optional: layer.optional, index: layer.indexFile ? await readIndex(layer.indexFile) : null });
    }
    const library = await openLibrary(specs);
    // A shipped install never hits this: CI fails when dist/ differs from a
    // fresh build. A bundle edited in place (a worktree, the write root)
    // does, and is searched correctly anyway.
    if (library.index.reason?.includes("does not match")) {
      log.warn("the search index does not match the bundle beside it; rebuilt it in memory", { reason: library.index.reason });
    }
    return library;
  }

  return {
    library() {
      if (!pending) {
        const opening = open();
        pending = opening;
        // A failed open (no bundle yet) is retried on the next call, not cached.
        opening.catch(() => {
          if (pending === opening) pending = null;
        });
      }
      return pending;
    },
    invalidate() {
      pending = null;
    },
  };
}
