// The remote Worker (src/worker/), called through its fetch handler exactly as
// Cloudflare calls it, with a fake fetch and an injected rate limiter. The
// knowledge data is built in process from knowledge/, as build.mjs --worker does.
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { before, describe, it } from "node:test";

import { build } from "esbuild";

import { LOCAL_ONLY_TOOLS, REMOTE_TOOLS, type RateLimiter, type WorkerHandler, createWorker } from "../src/worker/app.ts";
import { buildKbData } from "../src/worker/kb-build.ts";
import type { KbData } from "../src/worker/kb-data.ts";
import { KNOWLEDGE, TEST_VIEW_HTML, type Route, fakeFetch, fixture } from "./helpers.ts";

let kb: KbData;
before(async () => {
  kb = await buildKbData(KNOWLEDGE);
});

const site: Record<string, Route> = {
  "https://www.claudemod.com/browse": { body: fixture("claudemod/browse.html") },
  "https://www.claudemod.com/mods/theme-examples": { body: fixture("claudemod/detail-monorepo.html") },
  "https://www.claudemod.com/rss.xml": { body: fixture("claudemod/rss.xml") },
};

function worker(options: { routes?: Record<string, Route>; limiter?: RateLimiter | null } = {}): { w: WorkerHandler; urls: string[] } {
  const { fetch, urls } = fakeFetch(options.routes ?? {});
  const w = createWorker({ viewHtml: TEST_VIEW_HTML, kb, version: "test", fetch, limiter: options.limiter ?? null, minGapMs: 0, now: () => new Date("2026-12-08T12:00:00Z") });
  return { w, urls };
}

let nextId = 1;
/** One JSON-RPC request to /mcp, as claude.ai sends it. */
async function rpc(w: WorkerHandler, method: string, params: Record<string, unknown> = {}, ip = "203.0.113.7"): Promise<{ status: number; headers: Headers; body: any }> {
  const res = await w.fetch(
    new Request("https://modsmith-mcp.example.workers.dev/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "cf-connecting-ip": ip },
      body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params }),
    }),
  );
  return { status: res.status, headers: res.headers, body: await res.json() };
}

const call = async (w: WorkerHandler, name: string, args: Record<string, unknown> = {}): Promise<{ text: string; isError: boolean }> => {
  const r = await rpc(w, "tools/call", { name, arguments: args });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const result = r.body.result as { content: { text: string }[]; isError?: boolean };
  return { text: result.content.map((c) => c.text).join("\n"), isError: result.isError === true };
};

describe("remote Worker", () => {
  it("GET / describes the server in plain text", async () => {
    const res = await worker().w.fetch(new Request("https://x.example/"));
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type") ?? "", /^text\/plain/);
    assert.match(await res.text(), /modsmith remote MCP server[\s\S]*\/mcp/);
  });

  it("initializes, with instructions that name only its own tools as available", async () => {
    const r = await rpc(worker().w, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
    assert.equal(r.status, 200);
    assert.equal(r.body.result.serverInfo.name, "modsmith");
    assert.match(r.body.result.instructions, /no GitHub token/);
  });

  it("lists exactly the read-only tools, each read-only", async () => {
    const r = await rpc(worker().w, "tools/list");
    const tools = r.body.result.tools as { name: string; annotations?: { readOnlyHint?: boolean } }[];
    assert.deepEqual(tools.map((t) => t.name).sort(), [...REMOTE_TOOLS].sort());
    for (const t of tools) assert.equal(t.annotations?.readOnlyHint, true, t.name);
    for (const local of Object.keys(LOCAL_ONLY_TOOLS)) assert.ok(!tools.some((t) => t.name === local), local);
  });

  it("refuses a local-only tool by name and says where it lives", async () => {
    const { w, urls } = worker();
    for (const name of ["scaffold_mod", "validate_mod", "find_capability", "github_login", "api_lookup"]) {
      const r = await call(w, name, { folder: "/tmp/x" });
      assert.equal(r.isError, true, name);
      assert.match(r.text, new RegExp(`^${name} is not on this remote server: .* Use it from the modsmith plugin in Claude Code\\.$`));
    }
    assert.deepEqual(urls, []);
  });

  it("answers kb_search from the bundled knowledge, with each hit's rating", async () => {
    const r = await call(worker().w, "kb_search", { query: "play a sound", limit: 3 });
    assert.equal(r.isError, false);
    assert.match(r.text, /api\/audio/);
    assert.match(r.text, /T1 \(engine types and bundled skill\) · stable · checked on 2\.1\.337/);
  });

  it("kb_read reads a concept and keeps the lead warning", async () => {
    const w = worker().w;
    assert.match((await call(w, "kb_read", { id: "api/audio" })).text, /^Rating: T1/m);
    assert.match((await call(w, "kb_read", { id: "testing/plugin-eval" })).text, /Lead, not fact/);
  });

  it("ships no build machine path in the knowledge data", () => {
    assert.ok(kb.concepts.every((c) => c.root === ""));
    assert.ok(!JSON.stringify(kb).includes(fileURLToPath(new URL("..", import.meta.url))));
  });

  it("serves each view as a ui:// resource holding the app", async () => {
    const w = worker().w;
    const tools = (await rpc(w, "tools/list")).body.result.tools as { name: string; _meta?: { ui?: { resourceUri?: string } } }[];
    const uri = tools.find((t) => t.name === "search_mods")?._meta?.ui?.resourceUri;
    assert.equal(uri, "ui://mods/gallery/v1");
    const listed = (await rpc(w, "resources/list")).body.result.resources as { uri: string }[];
    assert.ok(listed.some((r) => r.uri === uri));
    const read = await rpc(w, "resources/read", { uri });
    const content = read.body.result.contents[0] as { uri: string; mimeType: string; text: string };
    assert.equal(content.mimeType, "text/html;profile=mcp-app");
    assert.match(content.text, /modsmith test view/);
  });

  it("answers search_mods from claudemod.com's browse page", async () => {
    const { w, urls } = worker({ routes: site });
    const r = await call(w, "search_mods", { query: "pane" });
    assert.equal(r.isError, false);
    assert.match(r.text, /results from https:\/\/www\.claudemod\.com\/browse\?q=pane&category=mod/);
    assert.deepEqual(urls, ["https://www.claudemod.com/browse?q=pane&category=mod"]);
  });

  it("never requests claudemod.com's /api/, even when a page redirects there", async () => {
    const { w, urls } = worker({
      routes: {
        "https://www.claudemod.com/browse": { status: 302, body: "", headers: { location: "/api/search?q=pane" } },
        "https://www.claudemod.com/api/": { body: "{}" },
      },
    });
    const r = await call(w, "search_mods", { query: "pane" });
    assert.equal(r.isError, true);
    assert.match(r.text, /robots\.txt disallows \/api\//);
    const direct = await call(w, "mod_source", { mod: "../api/x" });
    assert.equal(direct.isError, true);
    assert.ok(urls.every((u) => !new URL(u).pathname.startsWith("/api/")), urls.join(", "));
    assert.ok(urls.length > 0);
  });

  it("says when GitHub's anonymous limit is used up", async () => {
    const { w } = worker({ routes: { "https://api.github.com/": { status: 403, body: '{"message":"API rate limit exceeded"}' } } });
    const r = await call(w, "mod_source", { mod: "octo/mod" });
    assert.equal(r.isError, true);
    assert.match(r.text, /api\.github\.com answered 403/);
    assert.match(r.text, /60 requests an hour, shared by everyone/);
  });

  it("answers 429 past the per-IP limit, counting only tool calls", async () => {
    const seen: string[] = [];
    let left = 2;
    const limiter: RateLimiter = {
      limit: async ({ key }) => {
        seen.push(key);
        return { success: left-- > 0 };
      },
    };
    const w = worker({ limiter }).w;
    assert.equal((await rpc(w, "tools/list")).status, 200);
    assert.equal((await rpc(w, "tools/call", { name: "kb_search", arguments: { query: "pane" } })).status, 200);
    assert.equal((await rpc(w, "tools/call", { name: "kb_search", arguments: { query: "pane" } })).status, 200);
    const over = await rpc(w, "tools/call", { name: "kb_search", arguments: { query: "pane" } });
    assert.equal(over.status, 429);
    assert.equal(over.headers.get("retry-after"), "60");
    assert.match(over.body.error.message, /120 tool calls a minute/);
    assert.deepEqual(seen, ["203.0.113.7", "203.0.113.7", "203.0.113.7"]);
  });

  it("counts each tool call in a batch against the limit", async () => {
    let left = 1;
    const w = worker({ limiter: { limit: async () => ({ success: left-- > 0 }) } }).w;
    const batch = [1, 2, 3].map((id) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name: "kb_search", arguments: { query: "pane" } } }));
    const res = await w.fetch(
      new Request("https://x.example/mcp", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body: JSON.stringify(batch) }),
    );
    assert.equal(res.status, 429);
  });

  it("answers GET /mcp with 405 and other paths with 404", async () => {
    const w = worker().w;
    assert.equal((await w.fetch(new Request("https://x.example/mcp"))).status, 405);
    assert.equal((await w.fetch(new Request("https://x.example/other"))).status, 404);
  });

  it("bundles nothing that needs the local machine", async () => {
    const out = await build({
      entryPoints: [fileURLToPath(new URL("../src/worker/app.ts", import.meta.url))],
      bundle: true,
      write: false,
      metafile: true,
      packages: "external",
      platform: "neutral",
      format: "esm",
      logLevel: "silent",
    });
    const inputs = Object.keys(out.metafile.inputs);
    for (const local of ["src/server/exec.ts", "src/server/github/auth.ts", "src/server/api/types.ts", "src/server/tools/dev.ts", "src/server/tools/auth.ts", "src/server/tools/api.ts", "src/server/kb/ratings.ts", "src/server/server.ts"]) {
      assert.ok(!inputs.some((i) => i.endsWith(local)), `${local} is in the Worker bundle`);
    }
  });
});
