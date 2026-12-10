import * as z from "zod/v4";

import { type ApiData, type ApiEntry, type DriftData, apiDataSchema, driftDataSchema } from "../../contract/mod-views.ts";
import { type ApiNames, type Lookup, compareNames, extractNames, lookup } from "../api/types.ts";
import { viewSpec } from "../views/context.ts";
import { READ_LOCAL, clip, refusal } from "./common.ts";

const NO_TYPES =
  "No live mod types file was found. Claude Code writes one when its bundled plugin-authoring skill loads in a session (ask Claude to make a mod, or run /plugin-authoring), or once a mod has loaded. Set MODSMITH_TYPES_FILE to a claude-code.d.ts to point at one directly.";

/** "added" when the installed build has a name modsmith's knowledge lacks. */
function driftOf(manifest: ApiNames, hit: Lookup): ApiEntry["drift"] {
  const name = hit.name.replace(/^\$\./, "");
  const [noun, method] = name.split(".") as [string, string | undefined];
  const known =
    hit.kind === "method"
      ? (manifest.nouns[noun]?.includes(method ?? "") ?? false)
      : hit.kind === "noun"
        ? manifest.nouns[noun] !== undefined
        : hit.kind === "event"
          ? manifest.events.includes(hit.name)
          : manifest.exports.includes(hit.name);
  return known ? null : "added";
}

const entryOf = (manifest: ApiNames, hit: Lookup, docMax: number): ApiEntry => ({
  name: hit.name,
  kind: hit.kind,
  declaration: hit.declaration.length > 1_200 ? `${hit.declaration.slice(0, 1_200)}…` : hit.declaration,
  doc: hit.doc ? clip(hit.doc.replace(/\n{3,}/g, "\n\n"), docMax) : "",
  drift: driftOf(manifest, hit),
});

/** The first sentence of a doc comment, for a one-line list. */
const firstSentence = (doc: string): string => clip(doc.split(/(?<=\.)\s/)[0] ?? doc, 140);

const lookupInput = { name: z.string().min(1).max(120).describe('A $ method or noun, an event name, or a type name.') };

/** api_lookup: one name from the live types; for a noun, the view lists every method with its doc comment, with drift marked. */
export const apiLookupView = viewSpec<z.infer<z.ZodObject<typeof lookupInput>>, ApiData>({
  name: "api_lookup",
  title: "Look up the live mod API",
  description:
    'Reads a name from the mod types of the Claude Code installed here, so the answer matches this build: a method ("$.audio.play"), a noun ("$.ui"), an event ("tool.call") or an exported type ("PaneProps"). Returns the declaration and its doc comment, tagged T1 with the build it came from. For a noun it also lists each method, marking those newer than modsmith\'s knowledge.',
  inputSchema: lookupInput,
  outputSchema: apiDataSchema,
  rowsKey: "methods",
  uiBudgetBytes: 20_000,
  annotations: READ_LOCAL,
  run: async ({ name }, ctx) => {
    const t = await ctx.types();
    if (!t) throw refusal(NO_TYPES);
    const hit = lookup(t.text, name);
    const build = t.build ?? "unknown build";
    if (!hit) {
      const names = extractNames(t.text);
      const q = name.replace(/^\$\./, "").toLowerCase();
      const noun = names.nouns[q.split(".")[0] ?? ""];
      const near = noun
        ? noun.map((m) => `$.${q.split(".")[0]}.${m}`)
        : [
            ...Object.entries(names.nouns).flatMap(([n, ms]) => [`$.${n}`, ...ms.map((m) => `$.${n}.${m}`)]),
            ...names.events,
            ...names.exports,
          ]
            .filter((x) => x.toLowerCase().includes(q.split(".").pop() ?? q))
            .slice(0, 10);
      near.splice(20);
      throw refusal(`"${name}" is not in the mod types of ${build}.${near.length ? ` Close names: ${near.join(", ")}.` : " Try kb_search."}`);
    }
    const doc = hit.doc ? clip(hit.doc.replace(/\n{3,}/g, "\n\n"), 4_000) : "(no doc comment)";
    const lines = [`${hit.name} (${hit.kind}) · T1 (engine types) · ${build}`, `From: ${t.path}`, "", "```ts", hit.declaration, "```", "", doc];

    let methods: ApiEntry[] = [];
    let removed: string[] = [];
    if (hit.kind === "noun") {
      const noun = hit.name.replace(/^\$\./, "");
      const live = extractNames(t.text).nouns[noun] ?? [];
      methods = live.map((m) => lookup(t.text, `$.${noun}.${m}`)).filter((x): x is Lookup => x !== null).map((x) => entryOf(ctx.manifest, x, 600));
      removed = (ctx.manifest.nouns[noun] ?? []).filter((m) => !live.includes(m)).map((m) => `$.${noun}.${m}`);
      if (methods.length) {
        lines.push("", "Methods:", ...methods.map((m) => `- ${m.name}${m.drift ? " (new since modsmith's knowledge)" : ""}${m.doc ? `: ${firstSentence(m.doc)}` : ""}`));
      }
      if (removed.length) lines.push("", `In modsmith's knowledge (${ctx.manifest.build ?? "unknown build"}) but not in this build: ${removed.join(", ")}.`);
    }
    return {
      summary: lines.join("\n"),
      data: { kind: "api", query: name, build: t.build, knowledgeBuild: ctx.manifest.build, path: t.path, entry: entryOf(ctx.manifest, hit, 4_000), methods, removed },
    };
  },
});

/** api_drift: what the installed build adds to and removes from modsmith's knowledge; the view highlights both. */
export const apiDriftView = viewSpec<Record<string, never>, DriftData>({
  name: "api_drift",
  title: "Compare the mod API with modsmith's knowledge",
  description:
    "Compares the mod API names of the Claude Code installed here with the build modsmith's knowledge was written against: the $ nouns and methods, events and exported types added or removed since. Use it to tell whether an answer from kb_search may be out of date.",
  inputSchema: {},
  outputSchema: driftDataSchema,
  uiBudgetBytes: 20_000,
  annotations: READ_LOCAL,
  run: async (_args, ctx) => {
    const t = await ctx.types();
    if (!t) throw refusal(NO_TYPES);
    const live = extractNames(t.text, t.build);
    const { added, removed } = compareNames(ctx.manifest, live);
    const data: DriftData = { kind: "drift", build: t.build, knowledgeBuild: ctx.manifest.build, path: t.path, added, removed };
    const head = `modsmith's knowledge: ${ctx.manifest.build ?? "unknown"} · installed: ${t.build ?? "unknown build"} (${t.path})`;
    if (added.length === 0 && removed.length === 0) return { summary: `${head}\nNo drift: every $ noun, method, event and exported type matches.`, data };
    const list = (xs: string[]): string => (xs.length > 60 ? `${xs.slice(0, 60).join(", ")} and ${xs.length - 60} more` : xs.join(", ") || "none");
    return {
      summary: [
        head,
        `Drift: ${added.length} added, ${removed.length} removed.`,
        `Added: ${list(added)}`,
        `Removed: ${list(removed)}`,
        "Concepts that name a removed item may be out of date; check new items with api_lookup.",
      ].join("\n"),
      data,
    };
  },
});
