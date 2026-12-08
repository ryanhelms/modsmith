// Vendored from ryanhelms/mcp-app-developer src/server/okf/terms.ts (mcpapp-developer 0.1.0), copied 2026-12-08.
// Words for the search index. The same function reads concepts at build time
// and queries at run time, so a query word and an indexed word always agree.

// Words that carry no meaning on their own in this bundle's prose, plus the
// URL parts every footnote repeats.
const STOPWORDS = new Set(
  (
    "a an and are as at be been but by can could did do does for from had has have how i if in into is it its " +
    "me my no not of on or our so than that the their them then there these they this those to us was we were " +
    "what when where which who why will with would you your also each only should any all one " +
    "http https www com org md"
  ).split(" "),
);

/**
 * A light, predictable stemmer: plural "-ies" becomes "-y" and a plural "-s"
 * goes, so "iframes" finds "iframe" and "policies" finds "policy". Words ending
 * "ss", "us" or "is" keep their s ("css", "status", "analysis").
 */
function stem(word: string): string {
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.length > 3 && word.endsWith("s") && !/(?:ss|us|is)$/.test(word)) return word.slice(0, -1);
  return word;
}

/** Lower case, accents dropped, split on anything that is not a letter or digit. */
function words(text: string): string[] {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/);
}

/** The index terms of a text, in order, repeats kept: the tokenizer for documents and queries alike. */
export function tokenize(text: string): string[] {
  const out: string[] = [];
  for (const word of words(text)) {
    if (word.length < 2 || STOPWORDS.has(word)) continue;
    out.push(stem(word));
  }
  return out;
}

/** A phrase reduced to its words, for exact comparisons: "The app's iframe is blank" → "the app s iframe is blank". */
export function normalizePhrase(text: string): string {
  return words(text)
    .filter((w) => w.length > 0)
    .join(" ");
}
