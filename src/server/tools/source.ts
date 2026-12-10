import * as z from "zod/v4";

import { type TechniqueData, techniqueDataSchema } from "../../contract/mod-views.ts";
import type { Catalog } from "../catalog/client.ts";
import type { GitHub } from "../github/client.ts";
import { type RepoRef, parseRepoRef, repoSlug } from "../github/repo-ref.ts";
import { viewSpec } from "../views/context.ts";
import { READ_REMOTE, type Server, answer, fit, guarded, refusal, refuse, viewGuarded } from "./common.ts";

export interface SourceContext {
  catalog: Catalog;
  github: GitHub;
}

interface Resolved {
  ref: RepoRef;
  sha: string;
  license: string | null;
  page: string | null;
}

/** A claudemod slug or a GitHub URL / owner/repo, to a repo folder pinned at a commit. */
async function resolveMod(ctx: SourceContext, mod: string): Promise<Resolved | string> {
  let ref = parseRepoRef(mod);
  let license: string | null = null;
  let page: string | null = null;
  if (!ref || (!mod.includes("/") && !mod.includes("github"))) {
    const d = await ctx.catalog.get(mod);
    page = d.url;
    license = d.license;
    if (!d.repository) return `claudemod.com lists no repository for "${mod}".`;
    ref = parseRepoRef(d.repository);
    if (!ref) return `The repository "${d.repository}" listed for "${mod}" is not a GitHub URL modsmith can read.`;
  }
  const info = await ctx.github.repo(ref);
  const sha = await ctx.github.commit(ref, ref.ref ?? info.defaultBranch);
  return { ref, sha, license: info.license ?? license, page };
}

const COMMENT: Record<string, [string, string]> = {
  ts: ["// ", ""], tsx: ["// ", ""], js: ["// ", ""], mjs: ["// ", ""], cjs: ["// ", ""], json: ["", ""],
  css: ["/* ", " */"], md: ["<!-- ", " -->"], html: ["<!-- ", " -->"], sh: ["# ", ""], py: ["# ", ""], yml: ["# ", ""], yaml: ["# ", ""],
};

export function attributionHeader(fields: { repo: string; path: string; commit: string; author: string | null; license: string | null; lines: string; page: string | null }, file: string): string {
  const ext = file.split(".").pop()?.toLowerCase() ?? "";
  const [open, close] = COMMENT[ext] ?? ["// ", ""];
  const rows = [
    `Copied from https://github.com/${fields.repo}/blob/${fields.commit}/${fields.path}${fields.lines}`,
    `Repository: ${fields.repo} · commit ${fields.commit.slice(0, 12)}`,
    `Author: ${fields.author ?? "unknown"}`,
    `License: ${fields.license ?? "NO LICENSE: the author grants no reuse rights; ask before shipping this"}`,
    ...(fields.page ? [`Listed at: ${fields.page}`] : []),
  ];
  if (ext === "json") return "";
  return rows.map((r) => `${open}${r}${close}`).join("\n");
}

export function registerSource(server: Server, ctx: SourceContext): void {
  server.registerTool(
    "mod_source",
    {
      title: "Read a mod's code",
      description:
        "Reads a mod's files from GitHub, pinned to a commit. Give a claudemod.com slug or a GitHub URL (a monorepo folder works). Without file, lists the folder's files; with file, returns that file. Copy a piece of it with attribution using extract_technique.",
      inputSchema: {
        mod: z.string().min(1).max(300).describe('A claudemod.com slug ("theme-examples") or a GitHub URL or owner/repo.'),
        file: z.string().max(300).optional().describe('A path inside the mod folder, such as "hooks/register.tsx".'),
      },
      annotations: READ_REMOTE,
    },
    async ({ mod, file }) =>
      guarded(async () => {
        const r = await resolveMod(ctx, mod);
        if (typeof r === "string") return refuse(r);
        const where = `${repoSlug(r.ref)}${r.ref.path ? `/${r.ref.path}` : ""} @ ${r.sha.slice(0, 12)}`;
        if (!file) {
          const { files, truncated } = await ctx.github.tree(r.ref, r.sha);
          if (files.length === 0) return refuse(`${where} has no files.`);
          const rows = files.filter((f) => !f.path.includes("node_modules/")).map((f) => `${f.path} (${f.size} B)`);
          return answer(fit([`${files.length} files in ${where}${truncated ? " (GitHub cut the list)" : ""}; license ${r.license ?? "none"}:`], rows, 6_000, ["Read one with mod_source(mod, file)."]));
        }
        const text = await ctx.github.file(r.ref, r.sha, file);
        if (text === null) return refuse(`${where} has no file ${file}. List the files with mod_source(mod).`);
        const max = 24_000;
        const body = text.length > max ? `${text.slice(0, max)}\n… (${text.length - max} more characters; copy a range with extract_technique)` : text;
        return answer([`${file} from ${where} · license ${r.license ?? "none"}`, "", "```", body, "```"].join("\n"));
      }),
  );
}

const techniqueInput = {
  mod: z.string().min(1).max(300).describe("A claudemod.com slug or a GitHub URL or owner/repo."),
  file: z.string().min(1).max(300).describe("The file inside the mod folder."),
  start_line: z.number().int().min(1).optional().describe("First line to copy."),
  end_line: z.number().int().min(1).optional().describe("Last line to copy."),
};

/** extract_technique: code under its attribution header; the view shows the source, the license and a copy button. */
export const extractTechniqueView = viewSpec<z.infer<z.ZodObject<typeof techniqueInput>>, TechniqueData>({
  name: "extract_technique",
  title: "Copy code from a mod, with attribution",
  description:
    "Returns code from a mod's file, optionally a line range, under an attribution header: source URL at the commit, repository, author of the file's latest commit, and license. With no license the header says so: such code grants no reuse rights. GPL code makes the mod that copies it GPL.",
  inputSchema: techniqueInput,
  outputSchema: techniqueDataSchema,
  // The text answer carries up to 30,000 characters of code, which the model
  // needs whole; the kit's default 8 KB would cut it. A large excerpt then
  // passes the host's wire limit and shows as text, without the view.
  modelBudgetBytes: 40_000,
  uiBudgetBytes: 64_000,
  permissions: { clipboardWrite: {} },
  annotations: READ_REMOTE,
  run: ({ mod, file, start_line, end_line }, ctx) =>
    viewGuarded(async () => {
      const r = await resolveMod(ctx, mod);
      if (typeof r === "string") throw refusal(r);
      const text = await ctx.github.file(r.ref, r.sha, file);
      if (text === null) throw refusal(`No file ${file} in ${repoSlug(r.ref)}. List the files with mod_source(mod).`);
      const all = text.split("\n");
      const from = start_line ?? 1;
      const to = Math.min(end_line ?? all.length, all.length);
      if (from > to) throw refusal(`The file has ${all.length} lines; start_line ${from} is past end_line ${to}.`);
      const code = all.slice(from - 1, to).join("\n");
      if (code.length > 30_000) throw refusal(`That range is ${code.length} characters; copy a smaller range.`);
      const path = r.ref.path ? `${r.ref.path}/${file}` : file;
      const author = await ctx.github.fileAuthor(r.ref, r.sha, file);
      const lines = start_line || end_line ? `#L${from}-L${to}` : "";
      const header = attributionHeader({ repo: repoSlug(r.ref), path, commit: r.sha, author, license: r.license, lines, page: r.page }, file);
      // The view's data must fit its 64 KB budget, or the call fails, text and all.
      if (Buffer.byteLength(JSON.stringify({ header, code }), "utf8") > 60_000) throw refusal(`That range is too large to send once escaped; copy a smaller range.`);
      const licenseWarning = !r.license ? "none" : /^(A)?GPL/i.test(r.license) ? "copyleft" : null;
      const warning =
        licenseWarning === "none"
          ? "Warning: this code has no license, so its author grants no right to reuse it."
          : licenseWarning === "copyleft"
            ? `Note: ${r.license} code puts the mod that copies it under the same license.`
            : null;
      return {
        summary: [`Lines ${from}-${to} of ${path} (${repoSlug(r.ref)} @ ${r.sha.slice(0, 12)}).${warning ? `\n${warning}` : ""}`, "", "```", header, code, "```"].join("\n"),
        data: {
          kind: "technique",
          repo: repoSlug(r.ref),
          path,
          commit: r.sha,
          url: `https://github.com/${repoSlug(r.ref)}/blob/${r.sha}/${path}${lines}`,
          author,
          license: r.license,
          licenseWarning,
          warning,
          fromLine: from,
          toLine: to,
          header,
          code,
          page: r.page,
        },
      };
    }),
});
