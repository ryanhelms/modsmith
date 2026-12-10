// claudemod.com through Net: live search (/browse), detail pages (/mods/<slug>),
// the newest entries (/rss.xml) and a local index of every mod for fuzzy
// matching, built from the browse pages and cached. Never /api/.

import type { Net } from "../net.ts";
import { type ModCard, type ModDetail, type RssItem, parseBrowse, parseDetail, parseDetailCategory, parseRss } from "./parse.ts";

/** A detail page, with the category its breadcrumb names ("mod/interface"), or null. */
export type ModEntry = ModDetail & { category: string | null };

export const BASE = "https://www.claudemod.com";

export interface SearchQuery {
  q?: string | undefined;
  category?: string | undefined;
  sub?: string | undefined;
  surface?: "terminal" | "desktop" | undefined;
  page?: number | undefined;
}

const MAX_INDEX_PAGES = 30;

export class Catalog {
  readonly #net: Net;
  readonly #now: () => number;
  #index: { at: number; cards: ModCard[] } | null = null;
  readonly #indexTtl: number;

  constructor(net: Net, options: { now?: () => number; indexTtlMs?: number } = {}) {
    this.#net = net;
    this.#now = options.now ?? Date.now;
    this.#indexTtl = options.indexTtlMs ?? 60 * 60_000;
  }

  static browseUrl(q: SearchQuery): string {
    const p = new URLSearchParams();
    if (q.q) p.set("q", q.q);
    if (q.category) p.set("category", q.category);
    if (q.sub) p.set("sub", q.sub);
    if (q.surface) p.set("surface", q.surface);
    if (q.page && q.page > 1) p.set("page", String(q.page));
    const s = p.toString();
    return `${BASE}/browse${s ? `?${s}` : ""}`;
  }

  async search(q: SearchQuery): Promise<{ cards: ModCard[]; hasNext: boolean; url: string }> {
    const url = Catalog.browseUrl(q);
    const r = await this.#net.get(url);
    return { ...parseBrowse(r.text), url };
  }

  async get(slug: string): Promise<ModEntry> {
    const r = await this.#net.get(`${BASE}/mods/${encodeURIComponent(slug)}`);
    return { ...parseDetail(r.text, slug), category: parseDetailCategory(r.text) };
  }

  async recent(): Promise<RssItem[]> {
    const r = await this.#net.get(`${BASE}/rss.xml`);
    return parseRss(r.text);
  }

  /** Every mod listed under category=mod, from the browse pages. Cached for an hour. */
  async index(): Promise<ModCard[]> {
    if (this.#index && this.#now() - this.#index.at < this.#indexTtl) return this.#index.cards;
    const cards: ModCard[] = [];
    const seen = new Set<string>();
    for (let page = 1; page <= MAX_INDEX_PAGES; page++) {
      const { cards: got, hasNext } = await this.search({ category: "mod", page });
      for (const c of got) {
        if (!seen.has(c.slug)) {
          seen.add(c.slug);
          cards.push(c);
        }
      }
      if (!hasNext || got.length === 0) break;
    }
    this.#index = { at: this.#now(), cards };
    return cards;
  }
}

const STOP = new Set(
  "a an and the of to for in on with your you it its is are be by from that this as at or into over mod mods claude code plugin plugins".split(" "),
);

export function terms(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9$.\s-]/g, " ")
      .split(/[\s.-]+/)
      .filter((w) => w.length > 2 && !STOP.has(w))
      .map((w) => w.replace(/(ing|es|s)$/, "")),
  );
}

export const cardText = (c: ModCard): string => `${c.name} ${c.summary} ${c.badges.join(" ")}`;

/** The cards closest to a text, by shared terms weighted toward rare ones. */
export function rankSimilar(cards: readonly ModCard[], text: string, exclude: string | null, limit: number): { card: ModCard; score: number }[] {
  const docs = cards.map((c) => ({ card: c, t: terms(cardText(c)) }));
  const df = new Map<string, number>();
  for (const d of docs) for (const w of d.t) df.set(w, (df.get(w) ?? 0) + 1);
  const q = terms(text);
  const idf = (w: string): number => Math.log(1 + docs.length / (df.get(w) ?? 1));
  const qWeight = [...q].reduce((s, w) => s + idf(w), 0) || 1;
  return docs
    .filter((d) => d.card.slug !== exclude)
    .map((d) => {
      let shared = 0;
      for (const w of q) if (d.t.has(w)) shared += idf(w);
      return { card: d.card, score: shared / qWeight };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || (b.card.stars ?? 0) - (a.card.stars ?? 0))
    .slice(0, limit);
}
