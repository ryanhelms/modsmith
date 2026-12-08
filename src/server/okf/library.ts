// Vendored from ryanhelms/mcp-app-developer src/server/okf/library.ts (mcpapp-developer 0.1.0), copied 2026-12-08.
// The read model every read tool answers from: the concepts of one or more
// layers merged by id, with search, backlinks and the source register.
//
// Layers are how the overlay joins reads without changing a tool: it
// passes a second, "local" layer, and calls the knowledge base's invalidate()
// after a write. A later layer's concept replaces an earlier one with the same id,
// unless the two files are byte-identical.
import { stat } from "node:fs/promises";
import { posix } from "node:path";

import { type Concept, type Origin, conceptsOf, folderDescriptions } from "./concepts.js";
import { loadBundle } from "./load.js";
import { SearchEngine, type SearchIndexData, buildSearchIndex, serializeSearchIndex } from "./search.js";
import { normalizePhrase, tokenize } from "./terms.js";

export interface LayerSpec {
  origin: Origin;
  /** The layer's OKF bundle folder. */
  root: string;
  /** Its build-time search index, used only when it is the only layer and its digest matches. */
  index?: SearchIndexData | null | undefined;
  /** Skip the layer when its folder does not exist yet, as an overlay nobody has written to. */
  optional?: boolean | undefined;
}

export interface SearchOptions {
  /** Keep one type, compared without regard to letter case. */
  type?: string | undefined;
  /** Keep any of these types. */
  types?: readonly string[] | undefined;
  /** Keep concepts that carry every one of these tags, without regard to letter case. */
  tags?: readonly string[] | undefined;
  /** How many hits to return; `total` still counts them all. Default 8. */
  limit?: number | undefined;
}

export interface SearchHit {
  concept: Concept;
  score: number;
}

export interface SearchResult {
  hits: SearchHit[];
  /** Every match after the filters, of which `hits` is the first `limit`. */
  total: number;
}

export interface Folder {
  /** Bundle-relative, "" for concepts at the root. */
  path: string;
  count: number;
  /** Concept count per type, types in byte order. */
  types: Record<string, number>;
  /** What an index.md says the folder holds, if one does. */
  description: string | null;
}

export interface SourceEntry {
  id: string;
  title: string | null;
  resource: string | null;
  /** Its sources/<id> concept, when there is one. */
  concept: Concept | null;
  /** Concepts whose `sources` name this id, by id. */
  citedBy: Concept[];
}

export interface IndexState {
  source: "prebuilt" | "built";
  /** Why the prebuilt index was not used, when it was not. */
  reason: string | null;
}

export interface Staleness {
  state: "fresh" | "stale" | "unknown";
  /** The stale_after date, YYYY-MM-DD as written, or null. */
  date: string | null;
}

/** Whether a concept is past its stale_after (OKF 0.2 §5.5) at `now`. */
export function staleness(concept: Pick<Concept, "staleAfter">, now: Date = new Date()): Staleness {
  const raw = concept.staleAfter;
  const at = raw ? Date.parse(raw) : Number.NaN;
  if (!raw || Number.isNaN(at)) return { state: "unknown", date: null };
  return { state: now.getTime() >= at ? "stale" : "fresh", date: raw.slice(0, 10) };
}

/** Any form a caller may write an id in: "spec/lifecycle", "/spec/lifecycle.md", "okf://mcp-apps/spec/lifecycle". */
export function normalizeId(input: string): string {
  return input
    .trim()
    .replace(/^okf:\/\/mcp-apps\//, "")
    .replace(/^\/+/, "")
    .replace(/\.md$/, "")
    .replace(/\/+$/, "");
}

const byName = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const lower = (s: string): string => s.toLowerCase();

/** Classic edit distance, for suggesting the id a caller nearly typed. */
function distance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      current[j] = Math.min((previous[j] ?? 0) + 1, (current[j - 1] ?? 0) + 1, (previous[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previous = current;
  }
  return previous[b.length] ?? 0;
}

/** A score that puts an exact title or id match above any word match. */
const EXACT = 1000;

export class Library {
  readonly concepts: readonly Concept[];
  readonly folders: readonly Folder[];
  readonly sources: readonly SourceEntry[];
  readonly index: IndexState;
  private readonly byId: Map<string, Concept>;
  private readonly links: Map<string, Concept[]>;
  private readonly engine: SearchEngine;
  private readonly titleTerms: Map<string, Set<string>>;

  constructor(concepts: Concept[], descriptions: Map<string, string>, engine: SearchEngine, index: IndexState) {
    this.concepts = [...concepts].sort((a, b) => byName(a.id, b.id));
    this.byId = new Map(this.concepts.map((c) => [c.id, c]));
    this.engine = engine;
    this.index = index;
    this.titleTerms = new Map(this.concepts.map((c) => [c.id, new Set(tokenize(c.title))]));

    this.links = new Map();
    for (const c of this.concepts) {
      for (const target of c.links) {
        if (!this.byId.has(target)) continue;
        const list = this.links.get(target) ?? [];
        list.push(c);
        this.links.set(target, list);
      }
    }

    const folders = new Map<string, Folder>();
    for (const c of this.concepts) {
      const path = posix.dirname(c.id) === "." ? "" : posix.dirname(c.id);
      const folder = folders.get(path) ?? { path, count: 0, types: {}, description: descriptions.get(path) ?? null };
      folder.count += 1;
      const type = c.type || "untyped";
      folder.types[type] = (folder.types[type] ?? 0) + 1;
      folders.set(path, folder);
    }
    this.folders = [...folders.values()]
      .map((f) => ({ ...f, types: Object.fromEntries(Object.entries(f.types).sort(([a], [b]) => byName(a, b))) }))
      .sort((a, b) => byName(a.path, b.path));

    const sources = new Map<string, SourceEntry>();
    const entry = (id: string): SourceEntry => {
      let e = sources.get(id);
      if (!e) sources.set(id, (e = { id, title: null, resource: null, concept: null, citedBy: [] }));
      return e;
    };
    for (const c of this.concepts) {
      const m = /^sources\/([^/]+)$/.exec(c.id);
      if (m?.[1]) {
        const e = entry(m[1]);
        e.concept = c;
        e.title = c.title;
        e.resource = c.resource;
      }
    }
    for (const c of this.concepts) {
      for (const s of c.sources) {
        const e = entry(s.id);
        if (!e.citedBy.includes(c)) e.citedBy.push(c);
        e.title ??= s.title;
        e.resource ??= s.resource;
      }
    }
    this.sources = [...sources.values()].sort((a, b) => byName(a.id, b.id));
  }

  /** The concept with this id, in any form normalizeId accepts. */
  get(id: string): Concept | undefined {
    return this.byId.get(normalizeId(id));
  }

  /** The folder with this path, in the same loose forms as an id. */
  folder(path: string): Folder | undefined {
    const p = normalizeId(path);
    return this.folders.find((f) => f.path === p);
  }

  /** The distinct types, in byte order. */
  types(): string[] {
    return [...new Set(this.concepts.map((c) => c.type).filter(Boolean))].sort(byName);
  }

  /** Concepts that link to this one, by id. */
  backlinks(id: string): Concept[] {
    return this.links.get(normalizeId(id)) ?? [];
  }

  /** Concepts whose `sources` name this source id. */
  citedBy(sourceId: string): Concept[] {
    return this.sources.find((s) => s.id === sourceId)?.citedBy ?? [];
  }

  /**
   * Ranked concepts for a query. An exact id or title ranks first; the rest
   * rank by BM25 over title, id, tags, description, headings and body.
   */
  search(query: string, options: SearchOptions = {}): SearchResult {
    const scores = this.engine.score(query);
    // BM25 saturates: a concept that says "iframe" thirty times barely outscores
    // one that says it ten. The title is the best evidence of what a concept is
    // about, so each query word in it adds that word's rarity once more.
    const words = new Set(tokenize(query));
    for (const [id, score] of scores) {
      let bonus = 0;
      for (const w of this.titleTerms.get(id) ?? []) if (words.has(w)) bonus += this.engine.idf(w);
      if (bonus) scores.set(id, score + bonus);
    }
    const exactId = this.get(query);
    if (exactId) scores.set(exactId.id, (scores.get(exactId.id) ?? 0) + EXACT);
    const phrase = normalizePhrase(query);
    if (phrase) {
      for (const c of this.concepts) if (normalizePhrase(c.title) === phrase && c !== exactId) scores.set(c.id, (scores.get(c.id) ?? 0) + EXACT);
    }

    const type = options.type ? lower(options.type) : null;
    const types = options.types ? new Set(options.types.map(lower)) : null;
    const tags = (options.tags ?? []).map(lower);
    const hits: SearchHit[] = [];
    for (const [id, score] of scores) {
      const concept = this.byId.get(id);
      if (!concept) continue;
      if (type && lower(concept.type) !== type) continue;
      if (types && !types.has(lower(concept.type))) continue;
      if (tags.length) {
        const own = new Set(concept.tags.map(lower));
        if (!tags.every((t) => own.has(t))) continue;
      }
      hits.push({ concept, score });
    }
    hits.sort((a, b) => b.score - a.score || byName(a.concept.id, b.concept.id));
    return { hits: hits.slice(0, Math.max(0, options.limit ?? 8)), total: hits.length };
  }

  /**
   * The ids nearest to one that does not exist, for a "did you mean": ids a
   * few edits away, and a concept whose title the caller gave instead of its
   * id. Nothing looser, so a miss reads as a miss rather than as three
   * unrelated concepts.
   */
  suggest(input: string, n = 3): Concept[] {
    const wanted = lower(normalizeId(input));
    const near = this.concepts
      .map((c) => ({ c, d: Math.min(distance(wanted, c.id), distance(wanted, posix.basename(c.id))) }))
      .filter(({ d }) => d <= Math.max(3, Math.floor(wanted.length / 3)))
      .sort((a, b) => a.d - b.d || byName(a.c.id, b.c.id))
      .map(({ c }) => c);
    for (const hit of this.search(input, { limit: n }).hits) if (hit.score >= EXACT && !near.includes(hit.concept)) near.unshift(hit.concept);
    return near.slice(0, n);
  }
}

/** Opens every layer and merges them. Rejects with BundleNotFoundError when a required layer's folder is missing. */
export async function openLibrary(layers: readonly LayerSpec[]): Promise<Library> {
  const merged = new Map<string, Concept>();
  const descriptions = new Map<string, string>();
  const loaded: { spec: LayerSpec; digest: string }[] = [];
  for (const spec of layers) {
    if (spec.optional && !(await stat(spec.root).catch(() => null))?.isDirectory()) continue;
    const bundle = await loadBundle(spec.root);
    for (const c of conceptsOf(bundle, spec.origin)) {
      // A byte-identical copy keeps the earlier layer's origin: a write root that
      // is a worktree's whole bundle marks only what it changed as local.
      if (merged.get(c.id)?.digest === c.digest) continue;
      merged.set(c.id, c);
    }
    folderDescriptions(bundle, descriptions);
    loaded.push({ spec, digest: bundle.digest });
  }
  const concepts = [...merged.values()];

  const only = loaded.length === 1 ? loaded[0] : undefined;
  let index: IndexState;
  let data: SearchIndexData;
  if (only?.spec.index && only.spec.index.digest === only.digest) {
    data = only.spec.index;
    index = { source: "prebuilt", reason: null };
  } else {
    data = buildSearchIndex(concepts, only?.digest ?? "merged");
    const reason = !only
      ? "more than one layer is merged, so the index covers them all"
      : only.spec.index
        ? `the prebuilt index digest ${only.spec.index.digest.slice(0, 19)} does not match the bundle's ${only.digest.slice(0, 19)}`
        : "no prebuilt index was given";
    index = { source: "built", reason };
  }
  return new Library(concepts, descriptions, new SearchEngine(data), index);
}

/** The build-time index of the bundle at `root`, as dist/kb-index.json holds it. build.mjs calls this. */
export async function buildIndexFile(root: string): Promise<string> {
  const bundle = await loadBundle(root);
  return serializeSearchIndex(buildSearchIndex(conceptsOf(bundle, "shipped"), bundle.digest));
}
