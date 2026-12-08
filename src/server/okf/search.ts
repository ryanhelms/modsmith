// Vendored from ryanhelms/mcp-app-developer src/server/okf/search.ts (mcpapp-developer 0.1.0), copied 2026-12-08.
// The search index: BM25 over weighted fields, built once at build time into
// dist/kb-index.json and rebuilt in memory when it does not match the bundle.
//
// The index holds ids, term counts and the bundle digest, nothing else: no
// paths, no times, so two builds of one bundle are byte-identical.
import type { Concept } from "./concepts.js";
import { tokenize } from "./terms.js";

export const INDEX_FORMAT = "mcp-apps-kb-index/1";

/**
 * How much a word counts in each field. Doubled so every count stays a whole
 * number: a title word counts five times a body word.
 */
const WEIGHTS = { title: 10, id: 6, tags: 6, description: 4, headings: 3, body: 2 } as const;

// BM25's usual constants: term-frequency saturation and length normalisation.
const K1 = 1.2;
const B = 0.75;

export interface SearchIndexData {
  format: typeof INDEX_FORMAT;
  /** The digest of the bundle the index was built from (Bundle.digest). */
  digest: string;
  /** [concept id, weighted length], sorted by id. */
  docs: [string, number][];
  /** term → flat postings [doc, weighted count, doc, weighted count, …], docs ascending. */
  terms: Record<string, number[]>;
}

const byName = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function fieldsOf(c: Concept): [keyof typeof WEIGHTS, string][] {
  return [
    ["title", c.title],
    ["id", c.id],
    ["tags", c.tags.join(" ")],
    ["description", c.description],
    ["headings", c.headings.join("\n")],
    ["body", c.body],
  ];
}

/** Builds the index for a set of concepts; `digest` names the bundle they came from. */
export function buildSearchIndex(concepts: readonly Concept[], digest: string): SearchIndexData {
  const sorted = [...concepts].sort((a, b) => byName(a.id, b.id));
  const postings = new Map<string, number[]>();
  const docs: [string, number][] = sorted.map((concept, doc) => {
    const counts = new Map<string, number>();
    let length = 0;
    for (const [field, value] of fieldsOf(concept)) {
      for (const term of tokenize(value)) {
        counts.set(term, (counts.get(term) ?? 0) + WEIGHTS[field]);
        length += WEIGHTS[field];
      }
    }
    for (const [term, count] of counts) {
      let list = postings.get(term);
      if (!list) postings.set(term, (list = []));
      list.push(doc, count);
    }
    return [concept.id, length];
  });
  const terms: Record<string, number[]> = {};
  for (const term of [...postings.keys()].sort(byName)) terms[term] = postings.get(term) ?? [];
  return { format: INDEX_FORMAT, digest, docs, terms };
}

/**
 * One document and one term per line, so a change to the bundle shows as a
 * readable diff of dist/kb-index.json rather than one changed line.
 */
export function serializeSearchIndex(data: SearchIndexData): string {
  const docs = data.docs.map((d) => `    ${JSON.stringify(d)}`).join(",\n");
  const terms = Object.entries(data.terms)
    .map(([term, list]) => `    ${JSON.stringify(term)}: ${JSON.stringify(list)}`)
    .join(",\n");
  return [
    "{",
    `  "format": ${JSON.stringify(data.format)},`,
    `  "digest": ${JSON.stringify(data.digest)},`,
    `  "docs": [${docs ? `\n${docs}\n  ` : ""}],`,
    `  "terms": {${terms ? `\n${terms}\n  ` : ""}}`,
    "}",
    "",
  ].join("\n");
}

const isCountList = (v: unknown): v is number[] => Array.isArray(v) && v.length % 2 === 0 && v.every((n) => Number.isInteger(n) && n >= 0);

/** Reads dist/kb-index.json. Throws when the text is not an index of this format. */
export function parseSearchIndex(text: string): SearchIndexData {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    data = null;
  }
  const d = data as Partial<SearchIndexData> | null;
  const ok =
    d !== null &&
    typeof d === "object" &&
    d.format === INDEX_FORMAT &&
    typeof d.digest === "string" &&
    Array.isArray(d.docs) &&
    d.docs.every((e) => Array.isArray(e) && typeof e[0] === "string" && Number.isInteger(e[1])) &&
    typeof d.terms === "object" &&
    d.terms !== null &&
    Object.values(d.terms).every(isCountList);
  if (!ok) throw new Error(`not an mcp-apps-kb search index (format ${INDEX_FORMAT})`);
  return d as SearchIndexData;
}

/** BM25 over an index. Scores are per concept id. */
export class SearchEngine {
  private readonly postings: Map<string, number[]>;
  private readonly ids: string[];
  private readonly lengths: number[];
  private readonly averageLength: number;

  constructor(readonly data: SearchIndexData) {
    this.postings = new Map(Object.entries(data.terms));
    this.ids = data.docs.map((d) => d[0]);
    this.lengths = data.docs.map((d) => d[1]);
    const total = this.lengths.reduce((a, b) => a + b, 0);
    this.averageLength = this.ids.length ? total / this.ids.length : 0;
  }

  /** How rare a term is across the concepts: high for a word few use, 0 for one none use. */
  idf(term: string): number {
    const list = this.postings.get(term);
    if (!list) return 0;
    const df = list.length / 2;
    return Math.log(1 + (this.ids.length - df + 0.5) / (df + 0.5));
  }

  /** The BM25 score of every concept that holds at least one query term. */
  score(query: string): Map<string, number> {
    const scores = new Map<string, number>();
    for (const term of new Set(tokenize(query))) {
      const list = this.postings.get(term);
      if (!list) continue;
      const idf = this.idf(term);
      for (let i = 0; i < list.length; i += 2) {
        const doc = list[i] ?? 0;
        // Counts are stored doubled (WEIGHTS); halve them so K1 saturates as it is meant to.
        const tf = (list[i + 1] ?? 0) / WEIGHTS.body;
        const norm = K1 * (1 - B + (B * (this.lengths[doc] ?? 0)) / (this.averageLength || 1));
        const id = this.ids[doc] ?? "";
        scores.set(id, (scores.get(id) ?? 0) + (idf * tf * (K1 + 1)) / (tf + norm));
      }
    }
    return scores;
  }
}
