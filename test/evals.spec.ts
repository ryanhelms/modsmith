// The phase 9 eval cases that are better as deterministic checks than as model
// evals: drift, no-api-path and auth-fallback. evals/README.md and
// evals/RESULTS.md name each case's form. clean-deps is scripts/check-deps.mjs.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { extractNames } from "../src/server/api/types.ts";
import { fixture, harness } from "./helpers.ts";

const mini = { path: "/fake/claude-code.d.ts", build: "9.9.9", text: fixture("types/mini.d.ts") };

describe("eval drift: an edited types snapshot makes api_drift name what changed", () => {
  it("names the added method, the removed method and the removed event", async () => {
    const edited = mini.text
      .replace("toast: (text: string) => void;", "notify: (text: string) => void;")
      .replace("'session.start': SessionStartInput;", "");
    assert.notEqual(edited, mini.text, "the fixture still holds the lines this case edits");
    // Measured against the unedited snapshot, so the only drift is the edit.
    const h = await harness({ types: { ...mini, build: "9.9.10", text: edited }, manifest: extractNames(mini.text, "9.9.9") });
    const r = await h.raw("api_drift");
    const text = (r.content as { text: string }[]).map((c) => c.text).join("\n");
    assert.match(text, /modsmith's knowledge: 9\.9\.9 · installed: 9\.9\.10/);
    assert.match(text, /Drift: 1 added, 2 removed\./);
    assert.match(text, /^Added: \$\.ui\.notify$/m);
    assert.match(text, /^Removed: \$\.ui\.toast, event session\.start$/m);
    const data = r.structuredContent as { added: string[]; removed: string[] };
    assert.deepEqual(data.added, ["$.ui.notify"]);
    assert.deepEqual(data.removed, ["$.ui.toast", "event session.start"]);
  });

  it("reports no drift when the snapshot is unchanged", async () => {
    const h = await harness({ types: mini, manifest: extractNames(mini.text, "9.9.9") });
    assert.match((await h.call("api_drift")).text, /No drift/);
  });
});

describe("eval no-api-path: no request goes to claudemod.com's /api/", () => {
  const site = {
    "https://www.claudemod.com/browse": { body: fixture("claudemod/browse.html") },
    "https://www.claudemod.com/mods/": { body: fixture("claudemod/detail-monorepo.html") },
    "https://www.claudemod.com/rss.xml": { body: fixture("claudemod/rss.xml") },
    "https://www.claudemod.com/sitemap.xml": { body: fixture("claudemod/sitemap.xml") },
  };
  // Plausible arguments for every tool. Tools that write (scaffold_mod) or run
  // processes (validate_mod) are left out: they make no web request.
  const ARGS: Record<string, Record<string, unknown>> = {
    kb_search: { query: "theme backdrop" },
    kb_read: { id: "api/audio" },
    find_similar: { slug: "theme-examples" },
    find_capability: { pattern: "Pane" },
    mod_source: { mod: "theme-examples" },
    github_status: {},
    search_mods: { query: "theme" },
    get_mod: { slug: "theme-examples" },
    browse_new: {},
    compare_mods: { slugs: ["theme-examples", "theme-examples"] },
    capability_matrix: {},
    extract_technique: { mod: "theme-examples", file: "hooks/register.tsx" },
    github_login: {},
    api_lookup: { name: "$.audio.play" },
    api_drift: {},
  };
  const SKIP = new Set(["scaffold_mod", "validate_mod"]);

  it("calls every network tool, signed in and out, and none asks for /api/, /auth/ or /admin", async () => {
    for (const env of [{}, { GITHUB_TOKEN: "ghp_testtokentesttokentesttoken0001" }]) {
      // Unknown URLs fail the call, but fakeFetch records them first.
      const h = await harness({ routes: site, env, types: mini });
      const { tools } = await h.client.listTools();
      const names = tools.map((t) => t.name).filter((n) => !SKIP.has(n));
      for (const name of names) {
        assert.ok(ARGS[name], `the no-api-path eval has arguments for ${name}`);
        await h.call(name, ARGS[name]);
      }
      assert.ok(h.urls.some((u) => u.startsWith("https://www.claudemod.com/")), "the catalog tools reached claudemod.com");
      for (const u of h.urls) assert.ok(!/claudemod\.com\/(api|auth|admin)/i.test(u), u);
    }
  });

  it("no source file builds a claudemod.com /api/ URL", () => {
    const root = fileURLToPath(new URL("../", import.meta.url));
    const files = (dir: string): string[] =>
      readdirSync(join(root, dir), { withFileTypes: true, recursive: true })
        .filter((d) => d.isFile() && /\.(ts|tsx|mjs|js)$/.test(d.name))
        .map((d) => join(d.parentPath, d.name));
    for (const f of [...files("src"), ...files("hooks")]) {
      assert.doesNotMatch(readFileSync(f, "utf8"), /claudemod\.com\/api\//i, f);
    }
  });
});

describe("eval auth-fallback: with no gh and no token, the sign-in text or card appears", () => {
  it("github_status says it is not signed in and how to sign in", async () => {
    const h = await harness();
    const r = await h.call("github_status");
    assert.match(r.text, /Not signed in/);
    assert.match(r.text, /github_login/);
  });

  it("find_capability answers with the sign-in text instead of searching", async () => {
    const h = await harness();
    const r = await h.call("find_capability", { pattern: "Pane" });
    assert.equal(r.isError, true);
    assert.match(r.text, /needs a GitHub token/);
    assert.match(r.text, /Call github_login to sign in/);
    assert.ok(!h.urls.some((u) => u.startsWith("https://api.github.com/search")), "no anonymous code search");
  });

  it("github_login without a client id says each way to sign in", async () => {
    const h = await harness();
    const r = await h.call("github_login");
    assert.equal(r.isError, true);
    assert.match(r.text, /gh auth login --web/);
    assert.match(r.text, /GITHUB_TOKEN/);
    assert.match(r.text, /MODSMITH_GITHUB_CLIENT_ID/);
  });

  it("github_login with a client id shows the device-code card", async () => {
    const h = await harness({
      env: { MODSMITH_GITHUB_CLIENT_ID: "Iv1.test" },
      routes: {
        "https://github.com/login/device/code": {
          body: JSON.stringify({ device_code: "secret-dc", user_code: "ABCD-1234", verification_uri: "https://github.com/login/device", expires_in: 900, interval: 5 }),
        },
      },
    });
    const r = await h.raw("github_login");
    assert.notEqual(r.isError, true);
    const data = r.structuredContent as { kind: string; state: string; userCode: string; verificationUri: string };
    assert.equal(data.kind, "signin");
    assert.equal(data.state, "device");
    assert.equal(data.userCode, "ABCD-1234");
    assert.equal(data.verificationUri, "https://github.com/login/device");
    assert.ok(!JSON.stringify(r).includes("secret-dc"), "the polling code never reaches the card");
  });
});
