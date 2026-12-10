// Parsers for the pages claudemod.com serves: browse pages, mod detail pages,
// sitemap.xml and rss.xml. Node built-ins only: regex and string scanning, no DOM.
//
// The site is a Next.js app with Tailwind. Class names change with every
// restyle, so nothing here reads a class. The parsers anchor on:
//   - href="/mods/<slug>", aria-label, <h3>, title= attributes (browse cards)
//   - <nav aria-label="Pagination"> (browse pages)
//   - JSON-LD, the star button's title, the "Scanned at" commit link,
//     "$" prompt spans, href="/browse?q=" tag links (detail pages)
//   - <loc> (sitemap) and RSS element names (feed)
//
// Two quirks of the served HTML shape the preprocessing:
//   - Browse results stream in as <div hidden id="S:N"> blocks near </body>,
//     not inside <main>, so the whole document is scanned.
//   - <script> blocks carry an RSC payload that repeats the card data, and
//     React splits text with empty comments ("by <!-- -->anthropics",
//     "0<!-- --> <!-- -->listings"). Both are stripped before matching.

export class LayoutChangedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LayoutChangedError";
  }
}

export interface ModCard {
  slug: string;
  name: string;
  url: string;
  summary: string;
  badges: string[];
  stars: number | null;
  access: string | null;
}

export interface ModDetail {
  slug: string;
  name: string;
  description: string;
  url: string;
  repository: string | null;
  author: { name: string; url: string | null } | null;
  license: string | null;
  language: string | null;
  stars: number | null;
  access: string[];
  scannedCommit: string | null;
  scannedCommitUrl: string | null;
  installCommands: string[];
  tags: string[];
}

export interface SitemapData {
  mods: { slug: string; lastmod: string | null }[];
  categories: { category: string; sub: string | null }[];
}

export interface RssItem {
  slug: string;
  title: string;
  url: string;
  published: string | null;
  category: string | null;
  description: string;
  author: string | null;
  stars: number | null;
}

const SITE = "https://claudemod.com";

// ---------------------------------------------------------------------------
// Entities and text helpers

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  middot: "·",
  hellip: "…",
  mdash: "—",
  ndash: "–",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  bull: "•",
  copy: "©",
  reg: "®",
  trade: "™",
  rarr: "→",
  larr: "←",
  times: "×",
};

/**
 * Decodes named, decimal and hex HTML entities in one pass, so "&amp;lt;"
 * becomes "&lt;" and not "<". Unknown entities are left as they are.
 */
export function decodeEntities(s: string): string {
  return s.replace(/&(#[xX][0-9a-fA-F]+|#[0-9]+|[a-zA-Z][a-zA-Z0-9]*);/g, (whole, body: string) => {
    if (body.startsWith("#")) {
      const hex = body[1] === "x" || body[1] === "X";
      const code = Number.parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10);
      if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return whole;
      try {
        return String.fromCodePoint(code);
      } catch {
        return whole;
      }
    }
    return NAMED_ENTITIES[body] ?? whole;
  });
}

/** Removes tags, decodes entities and collapses whitespace. */
function textOf(html: string): string {
  return decodeEntities(html.replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();
}

/** Strips scripts, styles, svgs and comments: see the header comment. */
function cleanHtml(html: string): string {
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, "")
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg\s*>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "");
}

/** Reads one attribute from an opening tag, decoded. */
function attr(tag: string, name: string): string | null {
  const re = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i");
  const m = re.exec(tag);
  if (!m) return null;
  return decodeEntities(m[1] ?? m[2] ?? "");
}

/**
 * Parses a star count. Exact text like "49,384" wins; "49.4k" or "1.2M" is
 * scaled. Returns null for anything else.
 */
function parseCount(raw: string): number | null {
  const s = raw.trim().replace(/\s+/g, "");
  let m = /^(\d{1,3}(?:,\d{3})+|\d+)$/.exec(s);
  if (m && m[1] !== undefined) return Number(m[1].replace(/,/g, ""));
  m = /^(\d+(?:\.\d+)?)([kKmM])$/.exec(s);
  if (m && m[1] !== undefined && m[2] !== undefined) {
    const scale = m[2].toLowerCase() === "k" ? 1_000 : 1_000_000;
    return Math.round(Number(m[1]) * scale);
  }
  return null;
}

/** Stars from a tag whose title reads "49,384 GitHub stars · …", else its text. */
function starsFrom(html: string): number | null {
  const tagRe = /<(button|span|a|div)\b[^>]*\stitle="[^"]*GitHub stars?[^"]*"[^>]*>([\s\S]*?)<\/\1>/i;
  const m = tagRe.exec(html);
  if (!m) return null;
  const title = attr(m[0], "title") ?? "";
  const exact = /([\d,]+)\s+GitHub stars?/i.exec(title);
  if (exact && exact[1] !== undefined) {
    const n = parseCount(exact[1]);
    if (n !== null) return n;
  }
  return parseCount(textOf(m[2] ?? ""));
}

export function modUrl(slug: string): string {
  return `${SITE}/mods/${slug}`;
}

function slugFromModHref(href: string): string | null {
  const m = /\/mods\/([^/?#"\s]+)/.exec(href);
  if (!m || m[1] === undefined) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return m[1];
  }
}

// ---------------------------------------------------------------------------
// Browse pages

/*
 * "Recognisable browse page" marker: the result count under the <h1>, a
 * paragraph whose text is "<N> listings" ("0 listings" on a page with no
 * results, "268 listings" on /browse?category=mod). It is plain text, not a
 * class, and it is present whether or not any card rendered. A page with
 * cards is also recognisable without it.
 *
 * The count does not always equal the number of cards: /browse?q=theme&
 * category=mod says "14 listings" and shows 17 cards. Do not compare them.
 *
 * With a sub-category the paragraph goes on after the count: "0 listings ·
 * Panes, themes, rendering & UI upgrades" on an empty sub=interface search.
 */
const LISTINGS_MARKER = /<p\b[^>]*>\s*[\d,]+\s+listings?\b[^<]*<\/p>/i;

const CARD_ANCHOR = /<a\b[^>]*\shref="\/mods\/[^"]+"[^>]*>/gi;

export function parseBrowse(html: string): { cards: ModCard[]; hasNext: boolean } {
  const doc = cleanHtml(html);

  // Card anchors are the full-card overlay links: they carry an aria-label.
  const anchors: { index: number; tag: string; slug: string; label: string }[] = [];
  for (const m of doc.matchAll(CARD_ANCHOR)) {
    const tag = m[0];
    const label = attr(tag, "aria-label");
    const slug = slugFromModHref(attr(tag, "href") ?? "");
    if (label === null || slug === null || m.index === undefined) continue;
    anchors.push({ index: m.index, tag, slug, label });
  }

  const navIndex = doc.search(/<nav\b[^>]*\saria-label="Pagination"/i);
  const hasMarker = LISTINGS_MARKER.test(doc);
  if (anchors.length === 0 && !hasMarker) {
    throw new LayoutChangedError(
      'browse page: found no mod cards (<a aria-label href="/mods/…">) and no "<N> listings" count',
    );
  }

  const cards: ModCard[] = [];
  const seen = new Set<string>();
  const bodyEnd = doc.search(/<\/body\s*>/i);
  for (let i = 0; i < anchors.length; i++) {
    const a = anchors[i];
    if (a === undefined) continue;
    const start = a.index + a.tag.length;
    let end = anchors[i + 1]?.index ?? (bodyEnd >= 0 ? bodyEnd : doc.length);
    if (navIndex > start && navIndex < end) end = navIndex;
    const seg = doc.slice(start, end);
    if (seen.has(a.slug)) continue;
    seen.add(a.slug);
    cards.push(parseCard(seg, a.slug, a.label));
  }

  return { cards, hasNext: hasNextPage(doc, navIndex) };
}

function parseCard(seg: string, slug: string, label: string): ModCard {
  const h3 = /<h3\b[^>]*>([\s\S]*?)<\/h3>/i.exec(seg);
  const h3Index = h3?.index ?? -1;
  const name = (h3 ? textOf(h3[1] ?? "") : "") || label;

  // Breadcrumb ("Official / Interface"): the spans before <h3>, skipping the
  // aria-hidden "/" separator.
  const badges: string[] = [];
  if (h3Index >= 0) {
    const head = seg.slice(0, h3Index);
    for (const m of head.matchAll(/<span\b([^>]*)>([\s\S]*?)<\/span>/gi)) {
      if (/\saria-hidden="true"/i.test(` ${m[1] ?? ""}`)) continue;
      const t = textOf(m[2] ?? "");
      if (t !== "" && t !== "/") badges.push(t);
    }
  }

  const afterH3 = h3Index >= 0 ? seg.slice(h3Index) : seg;
  const p = /<p\b[^>]*>([\s\S]*?)<\/p>/i.exec(afterH3);
  const summary = p ? textOf(p[1] ?? "") : "";

  // Access footprint: a <div title="Reads Local Data: Draws UI, … · Scanned
  // at commit …">. The " · Scanned at …" suffix is dropped; ModDetail carries
  // the commit. Only <div> titles count: the install <button> title has a
  // colon too.
  let access: string | null = null;
  for (const m of seg.matchAll(/<div\b[^>]*\stitle="[^"]*"[^>]*>/gi)) {
    const title = attr(m[0], "title");
    if (title === null || /GitHub stars?/i.test(title) || !title.includes(":")) continue;
    access = stripScanSuffix(title);
    break;
  }

  return { slug, name, url: modUrl(slug), summary, badges, stars: starsFrom(seg), access };
}

function stripScanSuffix(title: string): string {
  return title.split(" · ")[0]?.trim() ?? title.trim();
}

/*
 * Pagination, as served: one <nav aria-label="Pagination"> holding
 * "Previous", "Page X of Y" and "Next". A live Next is <a href="…page=N+1">
 * wrapping a <button>Next</button>; on the last page Next is a bare disabled
 * <button>. When every result fits on one page the nav is not rendered at
 * all, so no nav means no next page.
 */
function hasNextPage(doc: string, navIndex: number): boolean {
  if (navIndex < 0) return false;
  const navEnd = doc.indexOf("</nav>", navIndex);
  const nav = doc.slice(navIndex, navEnd >= 0 ? navEnd : undefined);
  for (const m of nav.matchAll(/<a\b[^>]*\shref="[^"]*"[^>]*>([\s\S]*?)<\/a>/gi)) {
    if (/^next\b/i.test(textOf(m[1] ?? ""))) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Detail pages

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

function isObject(v: Json | undefined): v is { [k: string]: Json } {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function str(v: Json | undefined): string | null {
  if (typeof v !== "string") return null;
  const t = decodeEntities(v).trim();
  return t === "" ? null : t;
}

function hasType(node: { [k: string]: Json }, type: string): boolean {
  const t = node["@type"];
  return t === type || (Array.isArray(t) && t.includes(type));
}

function findSourceCode(html: string): { [k: string]: Json } | null {
  const re = /<script\b[^>]*\stype=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script\s*>/gi;
  for (const m of html.matchAll(re)) {
    let data: Json;
    try {
      data = JSON.parse(m[1] ?? "") as Json;
    } catch {
      continue;
    }
    const queue: Json[] = [data];
    while (queue.length > 0) {
      const node = queue.shift();
      if (Array.isArray(node)) {
        queue.push(...node);
      } else if (isObject(node)) {
        if (hasType(node, "SoftwareSourceCode")) return node;
        const graph = node["@graph"];
        if (graph !== undefined) queue.push(graph);
      }
    }
  }
  return null;
}

/**
 * Parses /mods/<slug>. Fields come from JSON-LD where it has them; the rest
 * come from the header area only, which ends at the first separator before
 * the README, so README text never leaks in.
 */
export function parseDetail(html: string, slug: string): ModDetail {
  const ld = findSourceCode(html);
  if (ld === null) {
    throw new LayoutChangedError(
      `detail page for "${slug}": no JSON-LD <script type="application/ld+json"> with a SoftwareSourceCode node`,
    );
  }

  const doc = cleanHtml(html);
  const mainStart = doc.search(/<main\b/i);
  const from = mainStart >= 0 ? mainStart : 0;
  // The README follows a <div data-slot="separator">. Fall back to the
  // sidebar's "Details" heading, then to the end of <main>.
  const rest = doc.slice(from);
  let cut = rest.search(/<div\b[^>]*\sdata-slot="separator"/i);
  if (cut < 0) cut = rest.search(/<h2\b[^>]*>\s*Details\s*<\/h2>/i);
  if (cut < 0) cut = rest.search(/<\/main\s*>/i);
  const header = cut >= 0 ? rest.slice(0, cut) : rest;

  const h1 = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(header);
  const name = str(ld["name"]) ?? (h1 ? textOf(h1[1] ?? "") : slug);

  const authorNode = ld["author"];
  const authorObj = Array.isArray(authorNode) ? authorNode[0] : authorNode;
  let author: ModDetail["author"] = null;
  if (isObject(authorObj)) {
    const authorName = str(authorObj["name"]);
    if (authorName !== null) author = { name: authorName, url: str(authorObj["url"]) };
  } else {
    const authorName = str(authorObj);
    if (authorName !== null) author = { name: authorName, url: null };
  }

  const license = isObject(ld["license"]) ? str(ld["license"]["name"]) : str(ld["license"]);
  const langNode = ld["programmingLanguage"];
  const language = isObject(langNode)
    ? str(langNode["name"])
    : Array.isArray(langNode)
      ? str(langNode[0])
      : str(langNode);

  // Access: a <span title="Reads Local Data: Draws UI, Reads files, Reads env
  // vars"> badge. The items are the part after the first colon.
  let access: string[] = [];
  for (const m of header.matchAll(/<span\b[^>]*\stitle="[^"]*"[^>]*>/gi)) {
    const title = attr(m[0], "title");
    if (title === null || /GitHub stars?/i.test(title)) continue;
    const colon = title.indexOf(":");
    if (colon < 0) continue;
    access = stripScanSuffix(title)
      .slice(colon + 1)
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s !== "");
    break;
  }

  // "Scanned at <a href="https://github.com/o/r/commit/<sha>">c089d18</a>".
  let scannedCommit: string | null = null;
  let scannedCommitUrl: string | null = null;
  const scan = /<a\b[^>]*\shref="(https:\/\/github\.com\/[^"]*\/commit\/[0-9a-fA-F]{7,40})"[^>]*>([\s\S]*?)<\/a>/i.exec(
    header,
  );
  if (scan) {
    scannedCommitUrl = decodeEntities(scan[1] ?? "");
    const shown = textOf(scan[2] ?? "");
    scannedCommit = /^[0-9a-fA-F]{7,40}$/.test(shown)
      ? shown
      : (/\/commit\/([0-9a-fA-F]{7})/.exec(scannedCommitUrl)?.[1] ?? null);
  }

  // Install commands: each sits in the span after a "$" prompt span.
  const installCommands: string[] = [];
  for (const m of header.matchAll(/<span\b[^>]*>\s*\$\s*<\/span>\s*<span\b[^>]*>([\s\S]*?)<\/span>/gi)) {
    const cmd = textOf(m[1] ?? "");
    if (cmd !== "") installCommands.push(cmd);
  }

  // Tags: links to /browse?q=<tag>.
  const tags: string[] = [];
  for (const m of header.matchAll(/<a\b[^>]*\shref="\/browse\?q=[^"]*"[^>]*>([\s\S]*?)<\/a>/gi)) {
    const t = textOf(m[1] ?? "");
    if (t !== "" && !tags.includes(t)) tags.push(t);
  }

  return {
    slug,
    name,
    description: str(ld["description"]) ?? "",
    url: str(ld["url"]) ?? modUrl(slug),
    repository: str(ld["codeRepository"]),
    author,
    license,
    language,
    stars: starsFrom(header),
    access,
    scannedCommit,
    scannedCommitUrl,
    installCommands,
    tags,
  };
}

/**
 * The entry's category from the detail page's breadcrumb, as the feed spells
 * it: "mod/interface", or "mod" with no sub-category. Null when the page has
 * no breadcrumb link to a category.
 */
export function parseDetailCategory(html: string): string | null {
  const nav = /<nav\b[^>]*\saria-label="Breadcrumb"[^>]*>([\s\S]*?)<\/nav>/i.exec(cleanHtml(html));
  if (!nav) return null;
  let found: string | null = null;
  for (const m of (nav[1] ?? "").matchAll(/\shref="\/browse\?([^"]*)"/gi)) {
    const q = new URLSearchParams(decodeEntities(m[1] ?? ""));
    const category = q.get("category");
    if (!category) continue;
    const sub = q.get("sub");
    found = sub ? `${category}/${sub}` : category;
  }
  return found;
}

// ---------------------------------------------------------------------------
// sitemap.xml

/** Reads a URL from <loc>. The site writes a raw "&" in query strings. */
function parseLoc(raw: string): URL | null {
  try {
    return new URL(decodeEntities(raw.trim()));
  } catch {
    return null;
  }
}

export function parseSitemap(xml: string): SitemapData {
  const mods: SitemapData["mods"] = [];
  const categories: SitemapData["categories"] = [];
  const seenMods = new Set<string>();
  const seenCats = new Set<string>();

  const blocks = [...xml.matchAll(/<url\b[^>]*>([\s\S]*?)<\/url>/gi)].map((m) => m[1] ?? "");
  if (blocks.length === 0 && !/<loc\b/i.test(xml)) {
    throw new LayoutChangedError("sitemap: no <url> or <loc> elements");
  }
  // A sitemap without <url> wrappers still has <loc>s: treat each as a block.
  const entries = blocks.length > 0 ? blocks : [...xml.matchAll(/<loc\b[^>]*>[\s\S]*?<\/loc>/gi)].map((m) => m[0]);

  for (const block of entries) {
    const loc = /<loc\b[^>]*>([\s\S]*?)<\/loc>/i.exec(block);
    if (!loc) continue;
    const url = parseLoc(unwrapCdata(loc[1] ?? ""));
    if (url === null) continue;

    const slug = /^\/mods\/([^/]+)\/?$/.exec(url.pathname)?.[1];
    if (slug !== undefined) {
      const decoded = safeDecodeUri(slug);
      if (seenMods.has(decoded)) continue;
      seenMods.add(decoded);
      const lastmod = /<lastmod\b[^>]*>([\s\S]*?)<\/lastmod>/i.exec(block);
      const lm = lastmod ? decodeEntities(unwrapCdata(lastmod[1] ?? "")).trim() : "";
      mods.push({ slug: decoded, lastmod: lm === "" ? null : lm });
      continue;
    }

    if (/^\/browse\/?$/.test(url.pathname)) {
      const category = url.searchParams.get("category");
      if (category === null || category === "") continue;
      const subRaw = url.searchParams.get("sub");
      const sub = subRaw === null || subRaw === "" ? null : subRaw;
      const key = `${category}\u0000${sub ?? ""}`;
      if (seenCats.has(key)) continue;
      seenCats.add(key);
      categories.push({ category, sub });
    }
  }

  return { mods, categories };
}

function safeDecodeUri(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function unwrapCdata(s: string): string {
  return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
}

// ---------------------------------------------------------------------------
// rss.xml

function rssField(item: string, tag: string): string | null {
  const m = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, "i").exec(item);
  if (!m) return null;
  const raw = m[1] ?? "";
  // CDATA content is literal; everything else is entity-encoded XML.
  const hasCdata = /<!\[CDATA\[/.test(raw);
  const text = hasCdata ? unwrapCdata(raw) : decodeEntities(raw);
  return text.replace(/\s+/g, " ").trim();
}

/*
 * Each description ends with a tail in one of these forms:
 *   (by @user)
 *   (by @user · 13 GitHub stars)
 *   (by @user · 13 GitHub stars · Access: Network / External)
 *   (by @user · Access: UI Only)
 * The tail is parsed for author and stars and removed from `description`.
 * The feed says "1 GitHub stars" for one star.
 */
const RSS_TAIL = /\s*\(by @([^\s·()]+)((?:\s*·\s*[^·()]*)*)\)\s*$/;

export function parseRss(xml: string): RssItem[] {
  const items = [...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)].map((m) => m[1] ?? "");
  if (items.length === 0 && !/<(rss|channel)\b/i.test(xml)) {
    throw new LayoutChangedError("rss: no <rss>/<channel> root and no <item> elements");
  }

  const out: RssItem[] = [];
  for (const item of items) {
    const link = rssField(item, "link") ?? rssField(item, "guid") ?? "";
    const slug = slugFromModHref(link);
    if (slug === null) continue;

    let description = rssField(item, "description") ?? "";
    let author: string | null = null;
    let stars: number | null = null;
    const tail = RSS_TAIL.exec(description);
    if (tail) {
      author = tail[1] ?? null;
      const starsMatch = /([\d,]+(?:\.\d+)?[kKmM]?)\s+GitHub stars?/i.exec(tail[2] ?? "");
      if (starsMatch && starsMatch[1] !== undefined) stars = parseCount(starsMatch[1]);
      description = description.slice(0, tail.index).trim();
    }

    const pub = rssField(item, "pubDate");
    let published: string | null = null;
    if (pub !== null && pub !== "") {
      const d = new Date(pub);
      published = Number.isNaN(d.getTime()) ? null : d.toISOString();
    }

    const category = rssField(item, "category");
    out.push({
      slug,
      title: rssField(item, "title") ?? slug,
      url: link,
      published,
      category: category === null || category === "" ? null : category,
      description,
      author,
      stars,
    });
  }
  return out;
}
