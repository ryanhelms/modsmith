import * as z from "zod/v4";

import {
  type CompareData,
  type CompareRow,
  type GalleryData,
  type ModCard as ViewCard,
  type ModData,
  compareDataSchema,
  galleryDataSchema,
  modDataSchema,
} from "../../contract/mod-views.ts";
import { Catalog, type ModEntry, cardText, rankSimilar } from "../catalog/client.ts";
import { LayoutChangedError, type ModCard, type RssItem, modUrl } from "../catalog/parse.ts";
import { NetError, redact } from "../net.ts";
import type { GitHub } from "../github/client.ts";
import { findMod } from "../views/capabilities.ts";
import { viewSpec } from "../views/context.ts";
import { READ_REMOTE, type Server, answer, clip, fit, guarded, refusal, viewGuarded } from "./common.ts";

export interface CatalogContext {
  catalog: Catalog;
  github: GitHub;
}

const CATEGORIES = ["mod", "plugin", "skill", "mcp-server", "hook", "agent", "command", "config", "harness", "ide-plugin"] as const;
const SUBS = ["automation", "context-memory", "dashboards", "games", "interface", "security", "while-you-wait"] as const;

const stars = (n: number | null): string => (n === null ? "" : ` · ★ ${n.toLocaleString("en-US")}`);

function cardRow(c: ModCard, i: number): string {
  return [
    `${i + 1}. ${c.name} (${c.slug})${stars(c.stars)}${c.badges.length ? ` · ${c.badges.join(" / ")}` : ""}`,
    `   ${clip(c.summary, 220)}`,
    ...(c.access ? [`   Access: ${clip(c.access, 160)}`] : []),
  ].join("\n");
}

/** A browse card as the gallery view draws it. */
function viewCard(c: ModCard): ViewCard {
  return {
    slug: c.slug,
    name: c.name,
    url: c.url,
    stars: c.stars,
    category: c.badges.find((b) => b !== "Official") ?? null,
    badges: c.badges,
    access: c.access,
    summary: c.summary,
    author: null,
    published: null,
  };
}

/** A feed item as the gallery view draws it. */
function feedCard(i: RssItem): ViewCard {
  return {
    slug: i.slug,
    name: i.title,
    url: i.url,
    stars: i.stars,
    category: i.category,
    badges: [],
    access: null,
    summary: i.description,
    author: i.author,
    published: i.published,
  };
}

const searchInput = {
  query: z.string().max(200).optional().describe("Words to search for. Leave out to browse a category."),
  category: z.enum(CATEGORIES).optional().describe('Kind of entry. Default "mod".'),
  sub: z.enum(SUBS).optional().describe("A mod sub-category."),
  surface: z.enum(["terminal", "desktop"]).optional().describe("Keep entries that work on this surface."),
  page: z.number().int().min(1).max(50).optional().describe("Result page, 24 entries each."),
};

/** search_mods: claudemod.com's live search; the view draws the results as cards. */
export const searchModsView = viewSpec<z.infer<z.ZodObject<typeof searchInput>>, GalleryData>({
  name: "search_mods",
  title: "Search claudemod.com",
  description:
    "Searches claudemod.com, the community directory of Claude Code mods, plugins, skills and MCP servers, live. Returns each entry's name, slug, stars, category, summary and access footprint. Get one in full with get_mod(slug).",
  inputSchema: searchInput,
  outputSchema: galleryDataSchema,
  rowsKey: "rows",
  uiBudgetBytes: 20_000,
  annotations: READ_REMOTE,
  run: ({ query, category, sub, surface, page }, ctx) =>
    viewGuarded(async () => {
      const r = await ctx.catalog.search({ q: query, category: category ?? "mod", sub, surface, page });
      const base = { kind: "gallery" as const, source: "search" as const, query: query ?? null, category: category ?? "mod", page: page ?? 1, hasNext: r.hasNext };
      if (r.cards.length === 0) {
        const text = `claudemod.com has no ${category ?? "mod"} entries matching that search. (${r.url})`;
        return { summary: text, data: { ...base, title: text, rows: [], notice: text } };
      }
      const title = `${r.cards.length} results from ${r.url}${r.hasNext ? ` (more on page ${(page ?? 1) + 1})` : ""}:`;
      return {
        summary: fit([title], r.cards.map(cardRow), 7_000, ["Details: get_mod(slug). Similar mods: find_similar."]),
        data: { ...base, title, rows: r.cards.map(viewCard), notice: null },
      };
    }),
});

/** The text answer for one entry, as get_mod gives it. */
export function modText(d: ModEntry, uses: ModData["capabilities"]): string {
  return [
    `${d.name} (${d.slug})${stars(d.stars)}`,
    d.description,
    "",
    `Page: ${d.url}`,
    `Repository: ${d.repository ?? "not listed"}`,
    `Author: ${d.author ? `${d.author.name}${d.author.url ? ` (${d.author.url})` : ""}` : "not listed"}`,
    `License: ${d.license ?? "none listed (no reuse rights are granted without one)"}`,
    ...(d.category ? [`Category: ${d.category}`] : []),
    ...(d.language ? [`Language: ${d.language}`] : []),
    `Access: ${d.access.length ? d.access.join(", ") : "not listed"}`,
    ...(d.scannedCommit ? [`Scanned at: ${d.scannedCommit}${d.scannedCommitUrl ? ` (${d.scannedCommitUrl})` : ""}`] : []),
    ...(d.tags.length ? [`Tags: ${d.tags.join(", ")}`] : []),
    ...(uses
      ? [
          `Its hooks use (capability matrix, at ${uses.sha.slice(0, 12)}): ${uses.methods.length ? uses.methods.join(", ") : "no $ methods"}; events: ${uses.events.length ? uses.events.join(", ") : "none"}.`,
        ]
      : []),
    ...(d.installCommands.length ? ["", "Install:", "```bash", ...d.installCommands, "```"] : []),
    "",
    "Read its files: mod_source(mod). Copy a piece with attribution: extract_technique.",
  ].join("\n");
}

const getInput = { slug: z.string().min(1).max(120).describe('The entry slug, as search_mods shows it, such as "theme-examples".') };

/** get_mod: one entry in full; the view adds the methods and events its hooks use, from the capability matrix. */
export const getModView = viewSpec<z.infer<z.ZodObject<typeof getInput>>, ModData>({
  name: "get_mod",
  title: "Get a mod from claudemod.com",
  description:
    "Reads one claudemod.com entry: description, GitHub repository (a folder in it for a monorepo), author, license, stars, category, access footprint, the commit the site scanned, install commands and tags, and the $ methods and events its hooks use when modsmith's capability matrix has it. Read its code with mod_source.",
  inputSchema: getInput,
  outputSchema: modDataSchema,
  uiBudgetBytes: 20_000,
  annotations: READ_REMOTE,
  run: ({ slug }, ctx) =>
    viewGuarded(async () => {
      const d = await ctx.catalog.get(slug);
      const found = findMod(ctx.capabilities, d.slug);
      const uses = found ? { sha: found.sha, methods: found.methods, events: found.events } : null;
      const { slug: s, name, description, url, repository, author, license, language, category, stars: st, access, scannedCommit, scannedCommitUrl, installCommands, tags } = d;
      return {
        summary: modText(d, uses),
        data: { kind: "mod", slug: s, name, description, url, repository, author, license, language, category, stars: st, access, scannedCommit, scannedCommitUrl, installCommands, tags, capabilities: uses },
      };
    }),
});

const newInput = {
  category: z.enum(CATEGORIES).optional().describe("Keep one kind of entry."),
  limit: z.number().int().min(1).max(50).optional().describe("How many, default 15."),
};

/** browse_new: the newest entries from the feed; the view draws them as cards. */
export const browseNewView = viewSpec<z.infer<z.ZodObject<typeof newInput>>, GalleryData>({
  name: "browse_new",
  title: "Newest on claudemod.com",
  description: "Lists the newest claudemod.com entries from its RSS feed (about 50), newest first, with category, author and stars.",
  inputSchema: newInput,
  outputSchema: galleryDataSchema,
  rowsKey: "rows",
  uiBudgetBytes: 20_000,
  annotations: READ_REMOTE,
  run: ({ category, limit }, ctx) =>
    viewGuarded(async () => {
      const items = (await ctx.catalog.recent()).filter((i) => !category || i.category === category || (i.category ?? "").startsWith(`${category}/`)).slice(0, limit ?? 15);
      const base = { kind: "gallery" as const, source: "new" as const, query: null, category: category ?? null, page: 1, hasNext: false };
      if (items.length === 0) {
        const text = `No recent ${category ?? ""} entries in the feed.`.replace("  ", " ");
        return { summary: text, data: { ...base, title: text, rows: [], notice: text } };
      }
      const title = `${items.length} newest${category ? ` ${category}` : ""} entries:`;
      return {
        summary: fit(
          [title],
          items.map(
            (i, n) =>
              `${n + 1}. ${i.title} (${i.slug})${i.category ? ` · ${i.category}` : ""}${i.published ? ` · ${i.published.slice(0, 10)}` : ""}${stars(i.stars)}${i.author ? ` · by ${i.author}` : ""}\n   ${clip(i.description, 200)}`,
          ),
        ),
        data: { ...base, title, rows: items.map(feedCard), notice: null },
      };
    }),
});

const compareInput = {
  slugs: z.array(z.string().min(1).max(120)).min(2).max(4).describe('Two to four claudemod.com slugs, such as ["theme-examples", "red-code"].'),
};

/** compare_mods: two to four entries side by side. */
export const compareModsView = viewSpec<z.infer<z.ZodObject<typeof compareInput>>, CompareData>({
  name: "compare_mods",
  title: "Compare mods",
  description:
    "Compares two to four claudemod.com entries side by side: stars, license, access footprint, category, language and repository. An entry the site does not have is marked as not found; the others still compare.",
  inputSchema: compareInput,
  outputSchema: compareDataSchema,
  uiBudgetBytes: 20_000,
  annotations: READ_REMOTE,
  run: ({ slugs }, ctx) =>
    viewGuarded(async () => {
      const unique = [...new Set(slugs.map((x) => x.trim()))];
      if (unique.length < 2) throw refusal("Give two to four different slugs.");
      const rows: CompareRow[] = [];
      for (const slug of unique) {
        try {
          const d = await ctx.catalog.get(slug);
          rows.push({ slug: d.slug, found: true, error: null, name: d.name, url: d.url, stars: d.stars, license: d.license, access: d.access, category: d.category, repository: d.repository, language: d.language });
        } catch (error) {
          if (!(error instanceof NetError || error instanceof LayoutChangedError)) throw error;
          rows.push({ slug, found: false, error: redact(error.message), name: slug, url: modUrl(slug), stars: null, license: null, access: [], category: null, repository: null, language: null });
        }
      }
      if (rows.every((r) => !r.found)) throw refusal(`None of those slugs could be read: ${rows.map((r) => `${r.slug}: ${r.error}`).join("; ")}`);
      const cell = (r: CompareRow, f: (r: CompareRow) => string): string => (r.found ? f(r) : "not found");
      const fields: [string, (r: CompareRow) => string][] = [
        ["Stars", (r) => (r.stars === null ? "unknown" : r.stars.toLocaleString("en-US"))],
        ["License", (r) => r.license ?? "none (no reuse rights)"],
        ["Category", (r) => r.category ?? "unknown"],
        ["Language", (r) => r.language ?? "unknown"],
        ["Access", (r) => (r.access.length ? r.access.join(", ") : "not listed")],
        ["Repository", (r) => r.repository ?? "not listed"],
      ];
      const lines = [
        `Comparing ${rows.length} entries on claudemod.com:`,
        "",
        ...rows.flatMap((r) => [
          `${r.name} (${r.slug})${r.found ? "" : ` · not found: ${r.error}`}`,
          ...(r.found ? fields.map(([label, f]) => `  ${label}: ${cell(r, f)}`) : []),
          "",
        ]),
        "Details: get_mod(slug). Code: mod_source(slug).",
      ];
      return { summary: lines.join("\n"), data: { kind: "compare", rows } };
    }),
});

/** The catalog's view tools, which register.ts registers through the kit. */
export const CATALOG_VIEWS = [searchModsView, getModView, browseNewView, compareModsView] as const;

/**
 * Registers the catalog's plain tools; the view tools register through the kit.
 * find_capability needs a GitHub token, so the remote Worker, which has none,
 * leaves it out with codeSearch: false.
 */
export function registerCatalog(server: Server, ctx: CatalogContext, options: { codeSearch?: boolean } = {}): void {
  server.registerTool(
    "find_similar",
    {
      title: "Find similar mods",
      description:
        "Finds claudemod.com mods like a given one (by slug) or like a description of the mod you want to build, ranked by shared terms in names, summaries and categories. Builds its index from every mod listing on first use, then caches it for an hour.",
      inputSchema: {
        slug: z.string().max(120).optional().describe("A mod to find neighbours of."),
        description: z.string().max(500).optional().describe("Or: what the mod you want does."),
        limit: z.number().int().min(1).max(20).optional().describe("How many, default 8."),
      },
      annotations: READ_REMOTE,
    },
    async ({ slug, description, limit }) =>
      guarded(async () => {
        if (!slug && !description) return answer("Give a slug or a description.");
        const cards = await ctx.catalog.index();
        let text = description ?? "";
        if (slug) {
          const self = cards.find((c) => c.slug === slug);
          text = `${text} ${self ? cardText(self) : (await ctx.catalog.get(slug)).description}`;
        }
        const ranked = rankSimilar(cards, text, slug ?? null, limit ?? 8);
        if (ranked.length === 0) return answer(`No listed mod shares terms with that. ${cards.length} mods were compared.`);
        return answer(
          fit(
            [`${ranked.length} mods most like ${slug ? `"${slug}"` : "that description"} (of ${cards.length} listed):`],
            ranked.map((r, i) => `${cardRow(r.card, i)}\n   match ${(r.score * 100).toFixed(0)}%`),
          ),
        );
      }),
  );

  if (options.codeSearch === false) return;

  server.registerTool(
    "find_capability",
    {
      title: "Find mods that use a capability",
      description:
        "Searches GitHub code for mods that use an API or pattern, such as \"$.audio.play\", \"component: 'Pane'\" or \"on('prompt.submit'\", inside hooks/ folders where mod modules live. Shows the repos and files, and marks the ones listed on claudemod.com. Needs a GitHub token (see github_status).",
      inputSchema: {
        pattern: z.string().min(2).max(120).describe("The code to look for, as it appears in a hooks module."),
        limit: z.number().int().min(1).max(50).optional().describe("How many files, default 20."),
      },
      annotations: READ_REMOTE,
    },
    async ({ pattern, limit }) =>
      guarded(async () => {
        const q = `"${pattern.replace(/"/g, "")}" path:hooks`;
        const found = await ctx.github.searchCode(q, limit ?? 20);
        const total = found.total;
        // Keep hits whose snippets hold the pattern as written; a hit with no snippets is kept.
        const hits = found.hits.filter((h) => h.fragments.length === 0 || h.fragments.some((f) => f.includes(pattern)));
        const dropped = found.hits.length - hits.length;
        const droppedNote = dropped ? ` ${dropped} hit${dropped === 1 ? "" : "s"} matched only the words, not ${pattern} as written, and ${dropped === 1 ? "was" : "were"} dropped.` : "";
        if (hits.length === 0) return answer(`GitHub code search found no hooks file using ${pattern} as written.${droppedNote}`);
        let listed = new Set<string>();
        try {
          listed = new Set((await ctx.catalog.index()).map((c) => c.slug.toLowerCase()));
        } catch {
          // Marking listed mods is a nicety; the hits stand without it.
        }
        const byRepo = new Map<string, typeof hits>();
        for (const h of hits) byRepo.set(h.repo, [...(byRepo.get(h.repo) ?? []), h]);
        const rows = [...byRepo.entries()].map(([repo, hs]) => {
          const name = repo.split("/")[1]!.toLowerCase();
          const mark = listed.has(name) ? ` · on claudemod.com as ${name}` : "";
          return [`- ${repo}${mark}`, ...hs.map((h) => `    ${h.path}  ${h.url}`)].join("\n");
        });
        return answer(fit([`${total} files on GitHub match ${pattern} under a hooks/ path; ${hits.length} shown, in ${byRepo.size} repos.${droppedNote}`], rows, 7_000, ["Read one with mod_source(repo URL, file)."]));
      }),
  );
}
