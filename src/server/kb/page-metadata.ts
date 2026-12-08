// Vendored from ryanhelms/mcp-app-developer src/server/kb/page-metadata.ts (mcpapp-developer 0.1.0), copied 2026-12-08.
// What kb_add_source learns about a page: its title, where it ends up after
// redirects, and when it last changed. Only metadata: the page's text is read
// no further than the size cap, used to find the title, and then dropped.
// Nothing here is stored except the fields of PageMetadata.

/** How much of a page is read, at most, to find its <title>. */
export const MAX_PAGE_BYTES = 256 * 1024;
/** How many redirects are followed before giving up. */
export const MAX_REDIRECTS = 5;

export interface PageMetadata {
  /** True when the final response was a 2xx. */
  read: boolean;
  /** The URL after redirects; the URL asked for when none were followed. */
  finalUrl: string;
  redirects: number;
  status: number | null;
  contentType: string | null;
  /** The page's <title> (or og:title), entities decoded, on one line; null when none was found. */
  title: string | null;
  /** The Last-Modified header as an ISO 8601 datetime in UTC. */
  lastModified: string | null;
  /** Why the page was not read, when it was not: "HTTP 404", "timed out after 10 s", ... */
  problem: string | null;
}

export interface FetchOptions {
  timeoutMs: number;
  userAgent: string;
  maxBytes?: number;
  maxRedirects?: number;
}

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? Number.parseInt(e.slice(2), 16) : Number.parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return NAMED[e.toLowerCase()] ?? whole;
  });
}

const clean = (s: string): string =>
  decodeEntities(s)
    // Control characters never belong in a title.
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);

/** The longest tag text read when looking at one <meta>; a real one is far shorter. */
const MAX_TAG = 2048;
const ATTRIBUTE = /([a-z][a-z0-9:_-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;

/**
 * The title of an HTML head: <title>, else og:title. The page is untrusted, so
 * this scans with indexOf rather than one regex over the whole text, and reads
 * attributes only within one bounded tag: no input makes it slower than linear.
 */
export function titleOf(html: string): string | null {
  const lower = html.toLowerCase();
  const open = lower.indexOf("<title");
  if (open >= 0) {
    const start = lower.indexOf(">", open);
    const end = start < 0 ? -1 : lower.indexOf("</title", start);
    if (end > start) {
      const t = clean(html.slice(start + 1, end));
      if (t) return t;
    }
  }
  for (let at = lower.indexOf("<meta"); at >= 0; at = lower.indexOf("<meta", at + 5)) {
    const close = lower.indexOf(">", at);
    const tag = html.slice(at, close < 0 ? Math.min(html.length, at + MAX_TAG) : Math.min(close, at + MAX_TAG));
    const attrs = new Map<string, string>();
    for (const m of tag.matchAll(ATTRIBUTE)) attrs.set((m[1] ?? "").toLowerCase(), m[2] ?? m[3] ?? "");
    if (attrs.get("property")?.toLowerCase() === "og:title") {
      const t = clean(attrs.get("content") ?? "");
      if (t) return t;
    }
    if (close < 0) break;
  }
  return null;
}

function isoOf(httpDate: string | null): string | null {
  if (!httpDate) return null;
  const t = Date.parse(httpDate);
  return Number.isNaN(t) ? null : new Date(t).toISOString().replace(/\.\d{3}Z$/, "Z");
}

/** Reads at most `max` bytes of a body, then cancels the rest. */
async function readCapped(body: ReadableStream<Uint8Array> | null, max: number): Promise<string> {
  if (!body) return "";
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (size < max) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      chunks.push(value.subarray(0, max - size));
      size += Math.min(value.byteLength, max - size);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return new TextDecoder("utf-8").decode(Buffer.concat(chunks));
}

const isHttp = (u: URL): boolean => u.protocol === "http:" || u.protocol === "https:";

/**
 * Fetches a page's metadata, following at most `maxRedirects` redirects, all
 * within one `timeoutMs`. Never throws for a network problem: it says what went
 * wrong in `problem`, so the caller can still record the source.
 */
export async function fetchPageMetadata(url: string, options: FetchOptions): Promise<PageMetadata> {
  const maxBytes = options.maxBytes ?? MAX_PAGE_BYTES;
  const maxRedirects = options.maxRedirects ?? MAX_REDIRECTS;
  const signal = AbortSignal.timeout(options.timeoutMs);
  const result: PageMetadata = { read: false, finalUrl: url, redirects: 0, status: null, contentType: null, title: null, lastModified: null, problem: null };
  let current = new URL(url);
  try {
    for (;;) {
      const res = await fetch(current, {
        redirect: "manual",
        signal,
        headers: { "user-agent": options.userAgent, accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5" },
      });
      result.status = res.status;
      result.finalUrl = current.href;
      const location = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && location) {
        await res.body?.cancel().catch(() => {});
        if (result.redirects >= maxRedirects) {
          result.problem = `stopped after ${maxRedirects} redirects`;
          return result;
        }
        const next = new URL(location, current);
        if (!isHttp(next)) {
          result.problem = `a redirect led to ${next.protocol} rather than http or https`;
          return result;
        }
        current = next;
        result.redirects += 1;
        continue;
      }
      result.contentType = res.headers.get("content-type")?.split(";")[0]?.trim() || null;
      result.lastModified = isoOf(res.headers.get("last-modified"));
      if (!res.ok) {
        await res.body?.cancel().catch(() => {});
        result.problem = `HTTP ${res.status}`;
        return result;
      }
      if (!result.contentType || /html|xml/i.test(result.contentType)) result.title = titleOf(await readCapped(res.body, maxBytes));
      else await res.body?.cancel().catch(() => {});
      result.read = true;
      return result;
    }
  } catch (error) {
    const e = error as Error & { cause?: { code?: string; message?: string } };
    result.problem =
      e.name === "TimeoutError" || e.name === "AbortError"
        ? `timed out after ${Math.round(options.timeoutMs / 100) / 10} s`
        : `could not connect (${e.cause?.code ?? e.cause?.message ?? e.message})`;
    return result;
  }
}
