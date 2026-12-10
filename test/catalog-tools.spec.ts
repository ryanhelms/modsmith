import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { fixture, harness } from "./helpers.ts";

const site = {
  "https://www.claudemod.com/browse": { body: fixture("claudemod/browse.html") },
  "https://www.claudemod.com/mods/theme-examples": { body: fixture("claudemod/detail-monorepo.html") },
  "https://www.claudemod.com/rss.xml": { body: fixture("claudemod/rss.xml") },
};

describe("catalog tools", () => {
  it("search_mods reads the live browse page and lists cards", async () => {
    const h = await harness({ routes: site });
    const r = await h.call("search_mods", { query: "theme" });
    assert.equal(r.isError, false);
    assert.match(r.text, /results from https:\/\/www\.claudemod\.com\/browse\?q=theme&category=mod/);
    assert.match(r.text, /^1\. .+ \([a-z0-9._-]+\)/m);
  });

  it("search_mods says so when nothing matches", async () => {
    const h = await harness({ routes: { "https://www.claudemod.com/browse": { body: fixture("claudemod/browse-empty.html") } } });
    const r = await h.call("search_mods", { query: "zzzz" });
    assert.match(r.text, /has no mod entries matching/);
  });

  it("refuses cleanly when the page layout has changed, instead of an empty list", async () => {
    const h = await harness({ routes: { "https://www.claudemod.com/browse": { body: fixture("claudemod/layout-changed.html") } } });
    const r = await h.call("search_mods", { query: "theme" });
    assert.equal(r.isError, true);
  });

  it("get_mod gives the repository, license and scanned commit", async () => {
    const h = await harness({ routes: site });
    const r = await h.call("get_mod", { slug: "theme-examples" });
    assert.match(r.text, /Repository: https:\/\/github\.com\/anthropics\/claude-plugins-official\/tree\/main\/plugins\/theme-examples/);
    assert.match(r.text, /License: Apache-2\.0/);
    assert.match(r.text, /Scanned at: [0-9a-f]{7}/);
  });

  it("browse_new lists the feed newest first", async () => {
    const h = await harness({ routes: site });
    const r = await h.call("browse_new", { limit: 2 });
    assert.match(r.text, /^2 newest entries:/);
  });

  it("find_similar ranks listed mods by shared terms", async () => {
    const h = await harness({ routes: site });
    const r = await h.call("find_similar", { description: "animated backdrops and themes for the desktop chat" });
    assert.equal(r.isError, false);
    assert.match(r.text, /match \d+%/);
  });

  it("no tool ever requests claudemod.com's /api/", async () => {
    const h = await harness({ routes: site });
    await h.call("search_mods", { query: "x" });
    await h.call("get_mod", { slug: "theme-examples" });
    await h.call("browse_new");
    await h.call("find_similar", { slug: "theme-examples" });
    assert.ok(h.urls.length > 0);
    for (const u of h.urls) assert.ok(!/claudemod\.com\/(api|auth|admin)/i.test(u), u);
  });

  it("find_capability keeps hits that hold the pattern as written and marks listed mods", async () => {
    const item = (repo: string, path: string, fragment: string) => ({ path, html_url: `https://github.com/${repo}/blob/x/${path}`, sha: "s", repository: { full_name: repo }, text_matches: [{ fragment }] });
    const h = await harness({
      env: { GITHUB_TOKEN: "ghp_testtokentesttokentesttoken0001" },
      routes: {
        ...site,
        "https://api.github.com/search/code": {
          body: JSON.stringify({
            total_count: 2,
            items: [item("anthropics/theme-examples", "hooks/sounds.ts", "await $.audio.play({ asset })"), item("someone/noise", "hooks/x.ts", "audio = play()")],
          }),
        },
      },
    });
    const r = await h.call("find_capability", { pattern: "$.audio.play" });
    assert.match(r.text, /anthropics\/theme-examples · on claudemod\.com as theme-examples/);
    assert.match(r.text, /1 hit matched only the words/);
    assert.ok(!r.text.includes("someone/noise"));
  });
});
