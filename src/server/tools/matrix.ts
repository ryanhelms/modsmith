import * as z from "zod/v4";

import { type MatrixColumn, type MatrixData, matrixDataSchema } from "../../contract/mod-views.ts";
import { type CapabilityMod, byNoun, splitMethod } from "../views/capabilities.ts";
import { viewSpec } from "../views/context.ts";
import { READ_LOCAL, fit } from "./common.ts";

const input = {
  noun: z.string().min(1).max(80).optional().describe('Keep mods that use a $ noun or method: "ui", "$.ui" or "$.ui.toast".'),
  event: z.string().min(1).max(80).optional().describe('Keep mods that listen for an event, such as "tool.call".'),
  mod: z.string().min(1).max(120).optional().describe("Keep mods whose slug contains this."),
};
type Args = z.infer<z.ZodObject<typeof input>>;

/** Each name and how many of the lists hold it, most held first. */
function columns(lists: readonly (readonly string[])[]): MatrixColumn[] {
  const count = new Map<string, number>();
  for (const list of lists) for (const n of new Set(list)) count.set(n, (count.get(n) ?? 0) + 1);
  return [...count.entries()].map(([name, mods]) => ({ name, mods })).sort((a, b) => b.mods - a.mods || a.name.localeCompare(b.name));
}

function keep(m: CapabilityMod, { noun, event, mod }: Args): boolean {
  if (mod && !m.slug.toLowerCase().includes(mod.toLowerCase())) return false;
  if (event && !m.events.includes(event)) return false;
  if (noun) {
    const [n, method] = noun.replace(/^\$\./, "").split(".") as [string, string | undefined];
    const uses = m.methods.map(splitMethod).filter((x): x is [string, string] => x !== null);
    if (!uses.some(([un, um]) => un === n && (!method || um === method))) return false;
  }
  return true;
}

const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? "" : "s"}`;

/** One mod, in full: each noun with the methods used, then the events. */
function modLine(m: CapabilityMod): string {
  const nouns = Object.entries(byNoun(m.methods)).map(([n, ms]) => `$.${n} (${ms.join(", ")})`);
  return `- ${m.slug} · ${m.license ?? "no license"}\n  ${nouns.length ? nouns.join("; ") : "no $ methods"}\n  events: ${m.events.length ? m.events.join(", ") : "none"}`;
}

/** capability_matrix: which community mods use which $ nouns and events; the view draws a grid. */
export const capabilityMatrixView = viewSpec<Args, MatrixData>({
  name: "capability_matrix",
  title: "Capability matrix of community mods",
  description:
    "Shows which community mods use which $ nouns and methods, and which events their hooks listen for, from a crawl of the most-starred mods on claudemod.com shipped with modsmith (names only, checked against the build its knowledge was written for). Without filters it gives each noun and event with the mods using it; filter by noun, event or mod for each mod's methods and events. Read a mod's code with mod_source(slug); search all of GitHub for a name with find_capability.",
  inputSchema: input,
  outputSchema: matrixDataSchema,
  rowsKey: "rows",
  uiBudgetBytes: 20_000,
  annotations: READ_LOCAL,
  run: async (args, ctx) => {
    const all = ctx.capabilities.mods;
    const mods = all.filter((m) => keep(m, args));
    const filter = { noun: args.noun ?? null, event: args.event ?? null, mod: args.mod ?? null };
    const filtered = filter.noun !== null || filter.event !== null || filter.mod !== null;
    const what = [args.noun ? `use ${args.noun}` : "", args.event ? `listen for ${args.event}` : "", args.mod ? `match "${args.mod}"` : ""].filter(Boolean).join(" and ");
    const base = { kind: "matrix" as const, build: ctx.capabilities.build, filter, total: all.length };
    if (mods.length === 0) {
      const text = `None of the ${all.length} mods in the capability matrix ${what || "has any names"}. find_capability searches all of GitHub instead.`;
      return { summary: text, data: { ...base, nouns: [], methods: [], events: [], rows: [], notice: text } };
    }
    const methods = columns(mods.map((m) => m.methods));
    const events = columns(mods.map((m) => m.events));
    const nouns = columns(mods.map((m) => Object.keys(byNoun(m.methods))));
    const methodIndex = new Map(methods.map((c, i) => [c.name, i]));
    const eventIndex = new Map(events.map((c, i) => [c.name, i]));
    const rows = mods.map((m) => ({
      slug: m.slug,
      repo: m.repo,
      sha: m.sha,
      license: m.license,
      methods: m.methods.map((x) => methodIndex.get(x)!),
      events: m.events.map((x) => eventIndex.get(x)!),
    }));

    const head = `${mods.length} of ${all.length} community mods${what ? ` that ${what}` : ""}, names checked against Claude Code ${ctx.capabilities.build ?? "(unknown build)"}.`;
    const tail = ["Read a mod's code: mod_source(slug). Search GitHub for a name: find_capability(pattern)."];
    let summary: string;
    if (filtered) {
      summary = fit([head], mods.map(modLine), 7_000, tail);
    } else {
      // The whole matrix, by column: per mod it would pass the model's budget.
      const used = (noun: string): string => methods.filter((c) => c.name.startsWith(`$.${noun}.`)).map((c) => c.name.slice(noun.length + 3)).join(", ");
      summary = [
        head,
        "",
        "$ nouns, by how many mods use them, with the methods used:",
        ...nouns.map((n) => `- $.${n.name}: ${plural(n.mods, "mod")} (${used(n.name)})`),
        "",
        `Events, by how many mods listen for them: ${events.map((e) => `${e.name} ${e.mods}`).join(", ")}.`,
        "",
        `Mods: ${mods.map((m) => m.slug).join(", ")}.`,
        "",
        "Filter by noun, event or mod for each mod's methods and events.",
        ...tail,
      ].join("\n");
    }
    return { summary, data: { ...base, nouns, methods, events, rows, notice: null } };
  },
});
