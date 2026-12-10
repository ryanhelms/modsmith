import { mkdir, readdir, stat, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";

import * as z from "zod/v4";

import { TEMPLATE_HELP, TEMPLATE_KINDS, type TemplateKind, nameProblem, scaffold } from "../dev/templates.ts";
import type { Exec } from "../exec.ts";
import { READ_LOCAL, type Server, answer, clip, refuse } from "./common.ts";

export interface DevContext {
  exec: Exec;
}

async function exists(p: string): Promise<boolean> {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

/** The lines of validate's report worth showing: results, problems and what the module hooks. */
function keyLines(out: string): string[] {
  return out
    .split("\n")
    .map((l) => l.trimEnd())
    .filter((l) => /^(✔|✘|⚠|Hosts)|❯|error|Error|Fix:/.test(l))
    .slice(0, 80);
}

export function registerDev(server: Server, ctx: DevContext): void {
  server.registerTool(
    "scaffold_mod",
    {
      title: "Start a new mod",
      description: `Writes a new mod folder from a template that passes claude plugin validate --strict: plugin.json, README.md, hooks/hooks.json and the hooks module. Kinds: ${TEMPLATE_KINDS.map((k) => `${k} (${TEMPLATE_HELP[k]})`).join("; ")}. Refuses a folder that already has files. Run validate_mod on it after each change.`,
      inputSchema: {
        directory: z.string().min(1).max(500).describe("An absolute path for the new mod folder; it must not exist yet or be empty."),
        name: z.string().min(1).max(64).describe('The mod name, such as "focus-timer": lowercase, hyphens, not starting with "claude".'),
        kind: z.enum(TEMPLATE_KINDS as [TemplateKind, ...TemplateKind[]]).describe("Which template to start from."),
        description: z.string().min(1).max(300).describe("One line saying what the mod does."),
        author: z.string().min(1).max(100).describe("The author name for plugin.json."),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async ({ directory, name, kind, description, author }) => {
      if (!isAbsolute(directory)) return refuse(`Give an absolute path; "${directory}" is relative.`);
      const problem = nameProblem(name);
      if (problem) return refuse(`"${name}" is not a usable mod name. ${problem}`);
      const dir = resolve(directory);
      if ((await exists(dir)) && (await readdir(dir)).length > 0) return refuse(`${dir} already has files. Pick a new or empty folder.`);
      const { files } = scaffold(kind, name, description, author);
      for (const [rel, text] of Object.entries(files)) {
        const p = join(dir, rel);
        await mkdir(dirname(p), { recursive: true });
        await writeFile(p, text);
      }
      return answer(
        [
          `Wrote the ${kind} mod "${name}" in ${dir}:`,
          ...Object.keys(files).map((f) => `- ${f}`),
          "",
          `Check it with validate_mod("${dir}"). Load it with: claude --plugin-dir ${dir}`,
        ].join("\n"),
      );
    },
  );

  server.registerTool(
    "validate_mod",
    {
      title: "Check a mod",
      description:
        "Runs claude plugin validate --strict on a mod folder, and claude plugin test when the folder has *.test.ts or *.test.tsx files. Returns the result lines: problems, what the module hooks and calls, and the fix for each problem. Needs the claude CLI on PATH.",
      inputSchema: { directory: z.string().min(1).max(500).describe("The absolute path of the mod folder (the one holding .claude-plugin/).") },
      annotations: READ_LOCAL,
    },
    async ({ directory }) => {
      if (!isAbsolute(directory)) return refuse(`Give an absolute path; "${directory}" is relative.`);
      const dir = resolve(directory);
      if (!(await exists(join(dir, ".claude-plugin", "plugin.json")))) return refuse(`${dir} has no .claude-plugin/plugin.json, so it is not a mod folder.`);
      const v = await ctx.exec("claude", ["plugin", "validate", "--strict", dir], { timeoutMs: 120_000 });
      if (v.code === 127 && !v.stdout) return refuse("The claude CLI was not found on PATH, so the mod cannot be validated here.");
      const lines = [`validate --strict: ${v.code === 0 ? "passed" : "failed"}`, ...keyLines(`${v.stdout}\n${v.stderr}`)];

      const all = await readdir(dir, { recursive: true });
      const hasTests = all.some((f) => /\.test\.tsx?$/.test(String(f)) && !String(f).includes("node_modules"));
      if (hasTests) {
        const t = await ctx.exec("claude", ["plugin", "test", dir], { timeoutMs: 180_000 });
        lines.push("", `plugin test: ${t.code === 0 ? "passed" : "failed"}`, clip(`${t.stdout}\n${t.stderr}`.trim(), 3_000));
      } else {
        lines.push("", "plugin test: skipped (no *.test.ts files).");
      }
      const text = lines.join("\n");
      return v.code === 0 ? answer(text) : { ...answer(text), isError: true };
    },
  );
}
