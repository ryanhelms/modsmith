// The capability matrix: which community mods use which `$` methods and
// events. scripts/capability-matrix.ts writes it at build time from a crawl
// of the mods' hooks folders, as names only, into src/api/capabilities.json.

import shipped from "../../api/capabilities.json" with { type: "json" };

export interface CapabilityMod {
  slug: string;
  repo: string;
  sha: string;
  license: string | null;
  /** Full names: "$.clock.every". */
  methods: string[];
  events: string[];
}

export interface Capabilities {
  /** The Claude Code build the names were checked against. */
  build: string | null;
  mods: CapabilityMod[];
}

export const SHIPPED_CAPABILITIES = shipped as Capabilities;

export const findMod = (c: Capabilities, slug: string): CapabilityMod | undefined => c.mods.find((m) => m.slug.toLowerCase() === slug.toLowerCase());

/** "$.clock.every" → ["clock", "every"]. */
export function splitMethod(name: string): [string, string] | null {
  const m = /^\$\.([^.]+)\.(.+)$/.exec(name);
  return m ? [m[1]!, m[2]!] : null;
}

/** A mod's methods grouped by noun: { clock: ["after", "every"] }. */
export function byNoun(methods: readonly string[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const name of methods) {
    const split = splitMethod(name);
    if (!split) continue;
    (out[split[0]] ??= []).push(split[1]);
  }
  return out;
}
