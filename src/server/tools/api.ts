import * as z from "zod/v4";

import { type ApiNames, type TypesFile, compareNames, extractNames, lookup } from "../api/types.ts";
import { READ_LOCAL, type Server, answer, clip, refuse } from "./common.ts";

export interface ApiContext {
  /** The names modsmith's knowledge was written against. */
  manifest: ApiNames;
  /** The live types file, found fresh on each call (a new Claude Code build writes a new one). */
  types: () => Promise<TypesFile | null>;
}

const NO_TYPES =
  "No live mod types file was found. Claude Code writes one when its bundled plugin-authoring skill loads in a session (ask Claude to make a mod, or run /plugin-authoring), or once a mod has loaded. Set MODSMITH_TYPES_FILE to a claude-code.d.ts to point at one directly.";

export function registerApi(server: Server, ctx: ApiContext): void {
  server.registerTool(
    "api_lookup",
    {
      title: "Look up the live mod API",
      description:
        'Reads a name from the mod types of the Claude Code installed here, so the answer matches this build: a method ("$.audio.play"), a noun ("$.ui"), an event ("tool.call") or an exported type ("PaneProps"). Returns the declaration and its doc comment, tagged T1 with the build it came from.',
      inputSchema: { name: z.string().min(1).max(120).describe('A $ method or noun, an event name, or a type name.') },
      annotations: READ_LOCAL,
    },
    async ({ name }) => {
      const t = await ctx.types();
      if (!t) return refuse(NO_TYPES);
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
        return refuse(`"${name}" is not in the mod types of ${build}.${near.length ? ` Close names: ${near.join(", ")}.` : " Try kb_search."}`);
      }
      const doc = hit.doc ? clip(hit.doc.replace(/\n{3,}/g, "\n\n"), 4_000) : "(no doc comment)";
      return answer(
        [`${hit.name} (${hit.kind}) · T1 (engine types) · ${build}`, `From: ${t.path}`, "", "```ts", hit.declaration, "```", "", doc].join("\n"),
      );
    },
  );

  server.registerTool(
    "api_drift",
    {
      title: "Compare the mod API with modsmith's knowledge",
      description:
        "Compares the mod API names of the Claude Code installed here with the build modsmith's knowledge was written against: the $ nouns and methods, events and exported types added or removed since. Use it to tell whether an answer from kb_search may be out of date.",
      inputSchema: {},
      annotations: READ_LOCAL,
    },
    async () => {
      const t = await ctx.types();
      if (!t) return refuse(NO_TYPES);
      const live = extractNames(t.text, t.build);
      const { added, removed } = compareNames(ctx.manifest, live);
      const head = `modsmith's knowledge: ${ctx.manifest.build ?? "unknown"} · installed: ${t.build ?? "unknown build"} (${t.path})`;
      if (added.length === 0 && removed.length === 0) return answer(`${head}\nNo drift: every $ noun, method, event and exported type matches.`);
      const list = (xs: string[]): string => (xs.length > 60 ? `${xs.slice(0, 60).join(", ")} and ${xs.length - 60} more` : xs.join(", ") || "none");
      return answer(
        [
          head,
          `Drift: ${added.length} added, ${removed.length} removed.`,
          `Added: ${list(added)}`,
          `Removed: ${list(removed)}`,
          "Concepts that name a removed item may be out of date; check new items with api_lookup.",
        ].join("\n"),
      );
    },
  );
}
