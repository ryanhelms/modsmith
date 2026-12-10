import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

import { compareNames, extractNames } from "../src/server/api/types.ts";
import { parseRepoRef, joinRepoPath } from "../src/server/github/repo-ref.ts";
import { fixture, harness } from "./helpers.ts";

const mini = { path: "/fake/claude-code.d.ts", build: "9.9.9", text: fixture("types/mini.d.ts") };

describe("knowledge tools", () => {
  it("kb_search shows each hit's tier, stability and build", async () => {
    const h = await harness();
    const r = await h.call("kb_search", { query: "play a sound", limit: 3 });
    assert.match(r.text, /api\/audio/);
    assert.match(r.text, /T1 \(engine types and bundled skill\) · stable · checked on 2\.1\.337/);
  });

  it("kb_search keeps one folder", async () => {
    const h = await harness();
    const r = await h.call("kb_search", { query: "pane", folder: "ui" });
    for (const line of r.text.split("\n").filter((l) => /^\d+\. /.test(l))) assert.match(line, /^\d+\. ui\//);
  });

  it("kb_read leads with the rating and refuses an unknown id with suggestions", async () => {
    const h = await harness();
    const r = await h.call("kb_read", { id: "api/audio" });
    assert.match(r.text, /^Rating: T1/m);
    const bad = await h.call("kb_read", { id: "api/audi" });
    assert.equal(bad.isError, true);
    assert.match(bad.text, /api\/audio/);
  });

  it("marks an undocumented concept as a lead", async () => {
    const h = await harness();
    const r = await h.call("kb_read", { id: "testing/plugin-eval" });
    assert.match(r.text, /Lead, not fact/);
  });
});

describe("live API tools", () => {
  it("api_lookup reads a method, an event and a type from the live file, tagged T1 and the build", async () => {
    const h = await harness({ types: mini });
    const m = await h.call("api_lookup", { name: "$.audio.play" });
    assert.match(m.text, /\$\.audio\.play \(method\) · T1 \(engine types\) · 9\.9\.9/);
    assert.match(m.text, /play: \(clip: Clip\) => Promise<void>;/);
    assert.match(m.text, /Plays a clip once\./);
    assert.match((await h.call("api_lookup", { name: "tool.call" })).text, /\(event\)/);
    assert.match((await h.call("api_lookup", { name: "Clip" })).text, /\(type\)/);
    const miss = await h.call("api_lookup", { name: "$.audio.pause" });
    assert.equal(miss.isError, true);
    assert.match(miss.text, /\$\.audio\.play/);
  });

  it("api tools say how to get a types file when there is none", async () => {
    const h = await harness({ types: null });
    const r = await h.call("api_lookup", { name: "$.ui" });
    assert.equal(r.isError, true);
    assert.match(r.text, /MODSMITH_TYPES_FILE/);
  });

  it("api_drift names what the live build added and removed", async () => {
    const shipped = extractNames(mini.text, "9.9.9");
    const edited = mini.text.replace("toast: (text: string) => void;", "notify: (text: string) => void;").replace("'session.start': SessionStartInput;", "");
    const drift = compareNames(shipped, extractNames(edited, "9.9.10"));
    assert.deepEqual(drift.added, ["$.ui.notify"]);
    assert.deepEqual(drift.removed, ["$.ui.toast", "event session.start"]);
    const h = await harness({ types: { ...mini, build: "9.9.10", text: edited } });
    const r = await h.call("api_drift");
    assert.match(r.text, /Drift: \d+ added/);
  });

  it("the shipped manifest holds names only", () => {
    const m = JSON.parse(readFileSync(new URL("../src/api/manifest.json", import.meta.url), "utf8"));
    assert.deepEqual(Object.keys(m).sort(), ["build", "events", "exports", "nouns"]);
    assert.ok(m.events.includes("tool.call"));
    assert.ok(m.nouns.audio.includes("play"));
    for (const name of [...m.events, ...m.exports]) assert.match(name, /^[\w.$-]+$/);
  });
});

describe("dev tools", () => {
  it("scaffold_mod writes a mod and refuses a folder with files", async () => {
    const h = await harness();
    const dir = join(mkdtempSync(join(tmpdir(), "ms-")), "focus-timer");
    const r = await h.call("scaffold_mod", { directory: dir, name: "focus-timer", kind: "pane", description: "A focus timer pane.", author: "Test" });
    assert.match(r.text, /Wrote the pane mod/);
    for (const f of [".claude-plugin/plugin.json", "README.md", "hooks/hooks.json", "hooks/register.tsx", "hooks/focus-timer.test.tsx"]) assert.ok(existsSync(join(dir, f)), f);
    assert.deepEqual(JSON.parse(readFileSync(join(dir, "hooks/hooks.json"), "utf8")), { modules: ["./register.tsx"] });
    const again = await h.call("scaffold_mod", { directory: dir, name: "focus-timer", kind: "pane", description: "x", author: "Test" });
    assert.equal(again.isError, true);
  });

  it("scaffold_mod refuses reserved and malformed names", async () => {
    const h = await harness();
    const dir = join(mkdtempSync(join(tmpdir(), "ms-")), "m");
    assert.match((await h.call("scaffold_mod", { directory: dir, name: "claude-thing", kind: "command", description: "x", author: "T" })).text, /reserved/);
    assert.match((await h.call("scaffold_mod", { directory: dir, name: "Bad_Name", kind: "command", description: "x", author: "T" })).text, /lowercase/);
  });

  it("validate_mod runs validate, and test only when there are tests", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ms-"));
    const h = await harness({ exec: { "claude plugin validate": { stdout: "✔ Validation passed" } } });
    assert.equal((await h.call("validate_mod", { directory: dir })).isError, true);
    await h.call("scaffold_mod", { directory: join(dir, "m"), name: "m", kind: "command", description: "x", author: "T" });
    // The scaffold ships a starter test, so plugin test runs on a new mod.
    assert.ok(existsSync(join(dir, "m", "hooks", "m.test.ts")));
    const r = await h.call("validate_mod", { directory: join(dir, "m") });
    assert.match(r.text, /validate --strict: passed/);
    assert.ok(h.execCalls.some((c) => c.startsWith("claude plugin test")));
    rmSync(join(dir, "m", "hooks", "m.test.ts"));
    const calls = h.execCalls.length;
    assert.match((await h.call("validate_mod", { directory: join(dir, "m") })).text, /skipped \(no \*\.test\.ts files\)/);
    assert.ok(!h.execCalls.slice(calls).some((c) => c.startsWith("claude plugin test")));
  });
});

describe("repo references", () => {
  it("reads repo URLs, monorepo folders and owner/repo", () => {
    assert.deepEqual(parseRepoRef("https://github.com/anthropics/claude-plugins-official/tree/main/plugins/theme-examples"), {
      owner: "anthropics", repo: "claude-plugins-official", ref: "main", path: "plugins/theme-examples",
    });
    assert.deepEqual(parseRepoRef("octo/mod.git"), { owner: "octo", repo: "mod", ref: null, path: "" });
    assert.equal(parseRepoRef("https://gitlab.com/a/b"), null);
    assert.equal(joinRepoPath("plugins/x", "../../secret"), null);
    assert.equal(joinRepoPath("plugins/x", "./hooks/a.ts"), "plugins/x/hooks/a.ts");
  });
});

const SHA = "c089d18a459b7dbe7f9bef0b72051eff412c5f80";
const gh = {
  "https://api.github.com/repos/octo/clock-mod/commits?": { body: JSON.stringify([{ author: { login: "octo" }, commit: { author: { name: "Octo" } } }]) },
  "https://api.github.com/repos/octo/clock-mod/commits/": { body: JSON.stringify({ sha: SHA }) },
  "https://api.github.com/repos/octo/clock-mod/git/trees/": { body: JSON.stringify({ truncated: false, tree: [{ path: "hooks/register.ts", type: "blob", size: 40 }, { path: "README.md", type: "blob", size: 10 }] }) },
  "https://api.github.com/repos/octo/clock-mod": { body: JSON.stringify({ full_name: "octo/clock-mod", default_branch: "main", stargazers_count: 3, description: null, license: { spdx_id: "MIT" } }) },
  "https://raw.githubusercontent.com/octo/clock-mod/": { body: "line one\nline two\nline three\n" },
};

describe("source tools", () => {
  it("mod_source lists files and reads one, pinned to the commit", async () => {
    const h = await harness({ routes: gh });
    const list = await h.call("mod_source", { mod: "octo/clock-mod" });
    assert.match(list.text, /hooks\/register\.ts/);
    assert.match(list.text, /c089d18a459b/);
    const file = await h.call("mod_source", { mod: "https://github.com/octo/clock-mod", file: "hooks/register.ts" });
    assert.match(file.text, /line two/);
    assert.ok(h.urls.some((u) => u.includes(`/${SHA}/hooks/register.ts`)));
  });

  it("extract_technique heads the code with repo, path, commit, author and license", async () => {
    const h = await harness({ routes: gh });
    const r = await h.call("extract_technique", { mod: "octo/clock-mod", file: "hooks/register.ts", start_line: 2, end_line: 3 });
    assert.match(r.text, new RegExp(`// Copied from https://github.com/octo/clock-mod/blob/${SHA}/hooks/register.ts#L2-L3`));
    assert.match(r.text, /\/\/ Author: @octo/);
    assert.match(r.text, /\/\/ License: MIT/);
    assert.match(r.text, /line two\nline three/);
    assert.ok(!r.text.includes("line one"));
  });

  it("extract_technique warns when there is no license", async () => {
    const h = await harness({ routes: { ...gh, "https://api.github.com/repos/octo/clock-mod": { body: JSON.stringify({ full_name: "octo/clock-mod", default_branch: "main", stargazers_count: 0, description: null, license: null }) } } });
    const r = await h.call("extract_technique", { mod: "octo/clock-mod", file: "hooks/register.ts" });
    assert.match(r.text, /no license/i);
    assert.match(r.text, /NO LICENSE/);
  });

  it("find_capability refuses clearly without a token", async () => {
    const h = await harness();
    const r = await h.call("find_capability", { pattern: "$.audio.play" });
    assert.equal(r.isError, true);
    assert.match(r.text, /needs a GitHub token/);
  });
});

describe("event extraction", () => {
  it("reads op events and expands classic hook events", () => {
    const dts = `declare module 'claude-code' {
  export type OpEventOf = {
      'ui.close': PaneCloseInput;
  };
  export type ClassicEventOf = {
      [E in ClassicHookEvent as \`classic.\${E}\`]: ClassicHookInputs[E];
  };
  type A = { hook_event_name: 'PreToolUse' };
  type B = { hook_event_name: 'Stop' };
}`;
    const n = extractNames(dts, "x");
    assert.ok(n.events.includes("ui.close"));
    assert.ok(n.events.includes("classic.PreToolUse"));
    assert.ok(n.events.includes("classic.Stop"));
  });
});
