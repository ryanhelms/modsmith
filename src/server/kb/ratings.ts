// Every modsmith concept is rated by its source. The OKF engine keeps only the
// standard frontmatter, so the ratings are read here from each file.

import { readFile } from "node:fs/promises";
import { join } from "node:path";

import type { Concept } from "@ryanhelms/okf";
import { parse } from "yaml";

export interface Rating {
  tier: string | null;
  stability: string | null;
  verifiedOn: string | null;
  since: string | null;
}

export const TIER_NAMES: Record<string, string> = {
  T1: "engine types and bundled skill",
  T2: "official docs and changelog",
  T3: "official example plugins",
  T4: "community mod source code",
  T5: "blogs, forums, social posts",
};

const str = (v: unknown): string | null => (v === undefined || v === null || v === "" ? null : String(v));

export class Ratings {
  readonly #cache = new Map<string, Rating>();

  async of(c: Concept): Promise<Rating> {
    const key = `${c.root}\0${c.path}\0${c.digest}`;
    const hit = this.#cache.get(key);
    if (hit) return hit;
    let fm: Record<string, unknown> = {};
    try {
      const text = await readFile(join(c.root, c.path), "utf8");
      const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
      if (m) fm = (parse(m[1]!) as Record<string, unknown> | null) ?? {};
    } catch {
      // A missing file has no rating; kb_check reports the file.
    }
    const r: Rating = { tier: str(fm["source_tier"]), stability: str(fm["stability"]), verifiedOn: str(fm["verified_on"]), since: str(fm["since"]) };
    this.#cache.set(key, r);
    return r;
  }
}

/** "T1 (engine types and bundled skill) · stable · checked on 2.1.337 · since 2.1.287", or "unrated". */
export function ratingText(r: Rating): string {
  const parts: string[] = [];
  if (r.tier) parts.push(TIER_NAMES[r.tier] ? `${r.tier} (${TIER_NAMES[r.tier]})` : r.tier);
  if (r.stability) parts.push(r.stability);
  if (r.verifiedOn) parts.push(`checked on ${r.verifiedOn}`);
  if (r.since) parts.push(`since ${r.since}`);
  return parts.length ? parts.join(" · ") : "unrated";
}

/** A T4/T5 or fragile fact is a lead to check, not a fact. */
export const isLead = (r: Rating): boolean => r.tier === "T4" || r.tier === "T5" || r.stability === "fragile" || r.stability === "undocumented";
