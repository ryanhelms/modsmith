import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  LayoutChangedError,
  decodeEntities,
  parseBrowse,
  parseDetail,
  parseRss,
  parseSitemap,
} from "../src/server/catalog/parse.ts";

const fixture = (name: string): string =>
  readFileSync(new URL(`./fixtures/claudemod/${name}`, import.meta.url), "utf8");

// --- browse --------------------------------------------------------------

test("parseBrowse reads every card field", () => {
  const { cards } = parseBrowse(fixture("browse.html"));
  assert.equal(cards.length, 3);
  assert.deepEqual(cards[0], {
    slug: "theme-examples",
    name: "Theme Examples",
    url: "https://claudemod.com/mods/theme-examples",
    summary:
      "Official Anthropic example plugin with 38 animated chat backdrops, frosted-glass panels, and /fireworks celebrations for the Claude Code desktop app.",
    badges: ["Official", "Interface"],
    stars: 49384,
    access: "Reads Local Data: Draws UI, Reads files, Reads env vars",
  });
  assert.deepEqual(
    cards.map((c) => c.slug),
    ["theme-examples", "claude-security", "token-weather"],
  );
});

test("parseBrowse decodes entities in badges and uses the exact star count", () => {
  const { cards } = parseBrowse(fixture("browse.html"));
  const weather = cards[2];
  assert.ok(weather);
  assert.deepEqual(weather.badges, ["Official", "Context & Memory"]);
  assert.equal(weather.stars, 1577); // title says 1,577; the button text says 1.6k
  assert.equal(weather.access, "UI Only: Draws UI");
});

test("parseBrowse ignores card-like markup inside <script>", () => {
  // The live page repeats card data in an RSC payload inside <script>.
  const payload = `<script>self.x=\x27<a aria-label="Ghost" href="/mods/rsc-payload-should-be-ignored"></a>\x27</script>`;
  const html = fixture("browse.html").replace("</head>", `${payload}</head>`);
  assert.ok(html.includes("rsc-payload-should-be-ignored"));
  const { cards } = parseBrowse(html);
  assert.equal(cards.length, 3);
  assert.ok(!cards.some((c) => c.slug === "rsc-payload-should-be-ignored"));
});

test("parseBrowse falls back to k-style text when the title has no count", () => {
  const html = fixture("browse.html").replace(
    'title="49,384 GitHub stars · Sign in with GitHub to star"',
    'title="GitHub stars · Sign in with GitHub to star"',
  );
  const { cards } = parseBrowse(html);
  assert.equal(cards[0]?.stars, 49400);
});

test("parseBrowse keeps a zero star count as 0, not null", () => {
  const html = fixture("browse.html").replace(
    'title="49,384 GitHub stars · Sign in with GitHub to star" aria-label="Star this mod on GitHub">49.4k',
    'title="0 GitHub stars · Sign in with GitHub to star" aria-label="Star this mod on GitHub">0',
  );
  assert.equal(parseBrowse(html).cards[0]?.stars, 0);
});

test("hasNext is true when the Pagination nav links a Next page", () => {
  assert.equal(parseBrowse(fixture("browse.html")).hasNext, true);
});

test("hasNext is false on the last page, where Next is a disabled button", () => {
  // Pagination nav as served on /browse?category=mod&page=12 (classes trimmed).
  const lastPageNav =
    '<nav aria-label="Pagination" class="mt-8 pt-6"><div><a href="/browse?category=mod&amp;page=11"><button data-slot="button" class="inline-flex">Previous</button></a></div>' +
    '<span class="text-xs">Page <strong class="text-foreground">12</strong> of <!-- -->12</span>' +
    '<div><button data-slot="button" class="inline-flex" disabled="">Next</button></div></nav>';
  const html = fixture("browse.html").replace(/<nav aria-label="Pagination"[\s\S]*?<\/nav>/, lastPageNav);
  const result = parseBrowse(html);
  assert.equal(result.cards.length, 3);
  assert.equal(result.hasNext, false);
});

test("hasNext ignores a Previous link that has no page parameter", () => {
  // Page 2 links Previous to "/browse?category=mod"; drop its Next link.
  const page2NoNext =
    '<nav aria-label="Pagination"><div><a href="/browse?category=mod"><button>Previous</button></a></div>' +
    "<span>Page <strong>2</strong> of 2</span><div><button disabled=\"\">Next</button></div></nav>";
  const html = fixture("browse.html").replace(/<nav aria-label="Pagination"[\s\S]*?<\/nav>/, page2NoNext);
  assert.equal(parseBrowse(html).hasNext, false);
});

test("hasNext is false when the page has no Pagination nav (one page of results)", () => {
  const html = fixture("browse.html").replace(/<nav aria-label="Pagination"[\s\S]*?<\/nav>/, "");
  const result = parseBrowse(html);
  assert.equal(result.cards.length, 3);
  assert.equal(result.hasNext, false);
});

test("an empty result page returns no cards and no next page", () => {
  assert.deepEqual(parseBrowse(fixture("browse-empty.html")), { cards: [], hasNext: false });
});

test("an empty sub-category page, whose count goes on after 'listings', returns no cards", () => {
  const html = fixture("browse-empty.html").replace(
    "<!-- -->listings</p>",
    "<!-- -->listings<!-- --> · Panes, themes, rendering &amp; UI upgrades</p>",
  );
  assert.notEqual(html, fixture("browse-empty.html"));
  assert.deepEqual(parseBrowse(html), { cards: [], hasNext: false });
});

test("parseBrowse throws LayoutChangedError on an unrecognisable page", () => {
  assert.throws(
    () => parseBrowse(fixture("layout-changed.html")),
    (err: unknown) => err instanceof LayoutChangedError && /listings/.test(err.message),
  );
});

// --- detail --------------------------------------------------------------

test("parseDetail reads a monorepo mod", () => {
  const d = parseDetail(fixture("detail-monorepo.html"), "theme-examples");
  assert.deepEqual(d, {
    slug: "theme-examples",
    name: "Theme Examples",
    description:
      "Official Anthropic example plugin with 38 animated chat backdrops, frosted-glass panels, and /fireworks celebrations for the Claude Code desktop app.",
    url: "https://claudemod.com/mods/theme-examples",
    repository: "https://github.com/anthropics/claude-plugins-official/tree/main/plugins/theme-examples",
    author: { name: "anthropics", url: "https://github.com/anthropics" },
    license: "Apache-2.0",
    language: "TypeScript",
    stars: 49384,
    access: ["Draws UI", "Reads files", "Reads env vars"],
    scannedCommit: "c089d18",
    scannedCommitUrl:
      "https://github.com/anthropics/claude-plugins-official/commit/c089d18a459b7dbe7f9bef0b72051eff412c5f80",
    installCommands: [
      "claude plugin marketplace add anthropics/claude-plugins-official",
      "claude plugin install theme-examples@claude-plugins-official",
    ],
    tags: ["official", "anthropic", "themes", "desktop", "ui"],
  });
});

test("parseDetail reads a plain-repo mod with no license and 0 stars", () => {
  const d = parseDetail(fixture("detail-repo.html"), "red-code");
  assert.equal(d.name, "Red Code");
  assert.equal(d.repository, "https://github.com/lejoey50-coder/red-code");
  assert.deepEqual(d.author, { name: "lejoey50-coder", url: "https://github.com/lejoey50-coder" });
  assert.equal(d.license, null);
  assert.equal(d.language, "TypeScript");
  assert.equal(d.stars, 0);
  assert.deepEqual(d.access, ["Draws UI"]);
  assert.equal(d.scannedCommit, "39a382f");
  assert.equal(
    d.scannedCommitUrl,
    "https://github.com/lejoey50-coder/red-code/commit/39a382f43169ec872c1e1d59885ef81d6160e675",
  );
  assert.deepEqual(d.installCommands, [
    "claude plugin marketplace add lejoey50-coder/red-code",
    "claude plugin install red-code@red-code-mods",
  ]);
  assert.deepEqual(d.tags, ["theme", "pixel-art", "ui", "animation", "interface", "typescript", "windows", "dark-mode"]);
});

test("parseDetail never takes anything from the README", () => {
  for (const [file, slug] of [
    ["detail-monorepo.html", "theme-examples"],
    ["detail-repo.html", "red-code"],
  ] as const) {
    const d = parseDetail(fixture(file), slug);
    const all = JSON.stringify(d);
    assert.ok(!all.includes("readme"), `${file}: README content leaked: ${all}`);
    assert.ok(!all.includes("README"), `${file}: README content leaked: ${all}`);
  }
});

test("parseDetail throws LayoutChangedError when JSON-LD is missing", () => {
  const html = fixture("detail-repo.html").replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g, "");
  assert.throws(
    () => parseDetail(html, "red-code"),
    (err: unknown) => err instanceof LayoutChangedError && /JSON-LD/.test(err.message),
  );
});

test("parseDetail throws LayoutChangedError when JSON-LD has no SoftwareSourceCode", () => {
  const html = fixture("detail-repo.html").replace('"@type":"SoftwareSourceCode"', '"@type":"WebPage"');
  assert.throws(() => parseDetail(html, "red-code"), LayoutChangedError);
});

test("parseDetail decodes entities in JSON-LD strings", () => {
  const html = fixture("detail-repo.html").replace('"name":"Red Code"', '"name":"Red &amp; Code"');
  assert.equal(parseDetail(html, "red-code").name, "Red & Code");
});

// --- entities ------------------------------------------------------------

test("decodeEntities handles named, decimal and hex entities in one pass", () => {
  assert.equal(decodeEntities("Context &amp; Memory"), "Context & Memory");
  assert.equal(decodeEntities("it&#x27;s &quot;on&quot; &#39;now&#39; &apos;ok&apos;"), `it's "on" 'now' 'ok'`);
  assert.equal(decodeEntities("&lt;b&gt; &#x1F600; &#8212;"), "<b> \u{1F600} —");
  assert.equal(decodeEntities("&amp;lt;"), "&lt;");
  assert.equal(decodeEntities("&unknown; & alone"), "&unknown; & alone");
});

// --- sitemap -------------------------------------------------------------

test("parseSitemap lists mods with lastmod", () => {
  const { mods } = parseSitemap(fixture("sitemap.xml"));
  assert.equal(mods.length, 5);
  assert.deepEqual(mods[0], { slug: "obra-superpowers", lastmod: "2026-12-08T22:10:13.954Z" });
  assert.ok(mods.every((m) => m.slug !== "" && !m.slug.includes("/")));
});

test("parseSitemap lists every category and sub-category", () => {
  const { categories } = parseSitemap(fixture("sitemap.xml"));
  assert.deepEqual(categories, [
    { category: "mod", sub: null },
    { category: "skill", sub: null },
    { category: "mcp-server", sub: null },
    { category: "command", sub: null },
    { category: "agent", sub: null },
    { category: "harness", sub: null },
    { category: "hook", sub: null },
    { category: "plugin", sub: null },
    { category: "config", sub: null },
    { category: "ide-plugin", sub: null },
    { category: "mod", sub: "dashboards" },
    { category: "mod", sub: "interface" },
    { category: "mod", sub: "context-memory" },
    { category: "mod", sub: "automation" },
    { category: "mod", sub: "security" },
    { category: "mod", sub: "while-you-wait" },
    { category: "mod", sub: "games" },
  ]);
});

test("parseSitemap reads query strings written with &amp; too", () => {
  const xml = fixture("sitemap.xml").replace(/category=mod&sub=/g, "category=mod&amp;sub=");
  const { categories } = parseSitemap(xml);
  assert.ok(categories.some((c) => c.category === "mod" && c.sub === "games"));
});

// --- rss -----------------------------------------------------------------

test("parseRss reads items, author and stars from the description tail", () => {
  const items = parseRss(fixture("rss.xml"));
  assert.equal(items.length, 3);
  assert.deepEqual(items[0], {
    slug: "horcrux",
    title: "Horcrux",
    url: "https://claudemod.com/mods/horcrux",
    published: "2026-11-22T14:48:40.000Z",
    category: "mod/while-you-wait",
    description: "Fixture text: a small game that's played while Claude works & waits.",
    author: "karanb192",
    stars: 6,
  });
  assert.equal(items[1]?.author, "rolottr");
  assert.equal(items[1]?.stars, null);
  assert.equal(items[1]?.description, "Fixture text: a plugin listed without a star count.");
  assert.equal(items[2]?.stars, 6962);
  assert.equal(items[2]?.published, "2026-11-21T14:40:27.000Z");
  assert.equal(
    items[2]?.description,
    "Fixture text: a plugin with a four-digit star count (and a parenthesis).",
  );
});

test("parseRss reads an access-only tail and an invalid date", () => {
  const xml =
    '<rss version="2.0"><channel><item><title>X</title><link>https://claudemod.com/mods/x</link>' +
    "<pubDate>not a date</pubDate><description>Does a thing. (by @someone · Access: Reads Local Data)</description></item></channel></rss>";
  const [item] = parseRss(xml);
  assert.ok(item);
  assert.equal(item.author, "someone");
  assert.equal(item.stars, null);
  assert.equal(item.description, "Does a thing.");
  assert.equal(item.published, null);
  assert.equal(item.category, null);
});

test("parseRss throws LayoutChangedError on a non-feed document", () => {
  assert.throws(() => parseRss(fixture("layout-changed.html")), LayoutChangedError);
});
