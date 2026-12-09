import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { Net, NetError, checkUrl, redact } from "../src/server/net.ts";
import { fakeFetch } from "./helpers.ts";

describe("Net", () => {
  it("never requests claudemod.com's /api/, /auth/ or /admin, in any case or spelling", async () => {
    const { fetch, urls } = fakeFetch({ "https://www.claudemod.com/": { body: "ok" } });
    const net = new Net({ fetch, minGapMs: 0 });
    for (const u of [
      "https://www.claudemod.com/api/mods",
      "https://www.claudemod.com/api/search?q=x",
      "https://www.claudemod.com/API/x",
      "https://www.claudemod.com/auth/github",
      "https://www.claudemod.com/admin",
      "https://www.claudemod.com/admin/users",
      "https://www.claudemod.com/api",
    ]) {
      await assert.rejects(net.get(u), (e: unknown) => e instanceof NetError && /robots\.txt disallows/.test(e.message), u);
    }
    assert.deepEqual(urls, []);
    await net.get("https://www.claudemod.com/browse?q=api");
    assert.deepEqual(urls, ["https://www.claudemod.com/browse?q=api"]);
  });

  it("refuses hosts off the allowlist and plain http", () => {
    assert.throws(() => checkUrl("https://evil.example/x"), /does not contact evil\.example/);
    assert.throws(() => checkUrl("http://claudemod.com/"), /Only https/);
    assert.throws(() => checkUrl("https://claudemod.com.evil.example/"), /does not contact/);
  });

  it("folds www.claudemod.com into claudemod.com", () => {
    assert.equal(checkUrl("https://www.claudemod.com/mods/x").href, "https://www.claudemod.com/mods/x");
  });

  it("caches a GET until it expires, and sends the generic user agent", async () => {
    let t = 0;
    const agents: string[] = [];
    const { fetch, urls } = fakeFetch({
      "https://www.claudemod.com/": (_u, init) => {
        agents.push(String((init?.headers as Record<string, string>)["User-Agent"]));
        return { body: "page" };
      },
    });
    const net = new Net({ fetch, minGapMs: 0, ttlMs: 1000, now: () => t });
    await net.get("https://www.claudemod.com/rss.xml");
    t = 500;
    await net.get("https://www.claudemod.com/rss.xml");
    assert.equal(urls.length, 1);
    t = 1500;
    await net.get("https://www.claudemod.com/rss.xml");
    assert.equal(urls.length, 2);
    assert.match(agents[0]!, /^Mozilla\/5\.0 \(compatible; modsmith/);
  });

  it("waits the minimum gap between two requests to one host", async () => {
    let t = 0;
    const slept: number[] = [];
    const { fetch } = fakeFetch({ "https://www.claudemod.com/": { body: "x" } });
    const net = new Net({ fetch, minGapMs: 250, now: () => t, sleep: async (ms) => { slept.push(ms); t += ms; } });
    await net.get("https://www.claudemod.com/a");
    await net.get("https://www.claudemod.com/b");
    assert.deepEqual(slept, [250]);
  });

  it("names the status on an error and never the token", async () => {
    const { fetch } = fakeFetch({ "https://api.github.com/": { status: 401, body: "no" } });
    const net = new Net({ fetch, minGapMs: 0 });
    await assert.rejects(
      net.get("https://api.github.com/user", { headers: { Authorization: "Bearer ghp_abcdefghijklmnopqrstuvwxyz0123456789" } }),
      (e: unknown) => e instanceof NetError && e.status === 401 && !e.message.includes("ghp_"),
    );
  });

  it("redacts tokens from text", () => {
    assert.equal(redact("token ghp_abcdefghijklmnopqrstuvwxyz0123 here"), "token [token] here");
    assert.equal(redact("Authorization: Bearer abc.def"), "Authorization: Bearer [token]");
    assert.equal(redact("github_pat_11ABCDEFG0123456789_abcdefghijklmnop"), "[token]");
  });
});
