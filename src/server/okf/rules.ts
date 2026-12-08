// Vendored from ryanhelms/mcp-app-developer src/server/okf/rules.ts (mcpapp-developer 0.1.0), copied 2026-12-08.
// Every rule the OKF check applies, with where it comes from.
//
// Three bases, because the OKF 0.2 spec is deliberately permissive and this
// bundle is not:
//   conformance  OKF 0.2 §11: what makes a bundle conformant at all.
//   spec         OKF 0.2 §4-§10: field shapes the spec says producers SHOULD follow.
//   bundle       this bundle's own rules, from the MCP Apps plan; stricter than OKF.
// A consumer of someone else's bundle would apply only the first. A producer
// checking the bundle it ships applies all three, and fails on any error.

export type RuleBasis = "conformance" | "spec" | "bundle";
export type Severity = "error" | "warning";

export interface Rule {
  basis: RuleBasis;
  severity: Severity;
  /** The spec section, or "plan" for a bundle rule. */
  section: string;
  summary: string;
}

const rule = (basis: RuleBasis, section: string, summary: string, severity: Severity = "error"): Rule => ({
  basis,
  severity,
  section,
  summary,
});

export const RULES = {
  utf8: rule("conformance", "§4", "Every markdown file is UTF-8."),
  "frontmatter-missing": rule("conformance", "§4, §11", "Every concept starts with a YAML frontmatter block."),
  "frontmatter-invalid": rule("conformance", "§4.1, §11", "Frontmatter is closed by a --- line and parses as one YAML mapping."),
  "type-missing": rule("conformance", "§4.1, §11", "Every concept has a non-empty string type."),
  "index-frontmatter": rule("conformance", "§8, §12", "index.md has no frontmatter; the root index.md may carry okf_version and nothing else."),
  "index-structure": rule("conformance", "§8", "index.md groups its entries under at least one heading."),
  "log-date-heading": rule("conformance", "§9", "Every ## heading in log.md is a real date in YYYY-MM-DD form."),
  "log-order": rule("conformance", "§9", "log.md dates run newest first, each date once."),

  "okf-version": rule("spec", "§12", 'okf_version, when present, is the string "0.2".'),
  "field-shape": rule("spec", "§4.1, §5.4, §10.2", "title, description and resource are strings, tags a list of strings, status draft, stable or deprecated, and an Attested Computation has a runtime."),
  timestamp: rule("spec", "§5", "Every timestamp is an ISO 8601 datetime with an explicit UTC offset."),
  "generated-shape": rule("spec", "§5.2", "generated is a mapping with by."),
  "verified-shape": rule("spec", "§5.2", "verified is one {by, at} mapping or a list of them."),
  actor: rule("spec", "§7", "Every actor is <producer>/<version>, human:<id> or process:<id>."),
  "sources-shape": rule("spec", "§5.1", "sources is a list of mappings, each with a resource; credibility signals have their stated types."),
  "source-id-duplicate": rule("spec", "§5.1", "Source ids are unique within a concept, so a footnote names one source."),
  "footnote-source": rule("spec", "§5.1", "Every footnote label is the id of one of the concept's sources."),
  stale: rule("spec", "§5.5", "The concept is past its stale_after.", "warning"),

  "okf-version-missing": rule("bundle", "plan", 'The root index.md declares okf_version "0.2".'),
  "log-frontmatter": rule("bundle", "plan", "log.md has no frontmatter (OKF 0.2 §9 defines none)."),
  "index-missing": rule("bundle", "plan", "The root, and every folder that holds markdown, has an index.md."),
  "link-broken": rule("bundle", "plan", "Every link inside the bundle resolves to a file or folder in it."),
  provenance: rule("bundle", "plan", "Every concept has generated and stale_after."),
  "verified-human": rule("bundle", "plan", "Only a person verifies: every verified actor is human:<id>."),
  "source-id": rule("bundle", "plan", "Every source has an id that is safe as a file name and a footnote label."),
  "source-conflict": rule("bundle", "plan", "One source id names one resource across the bundle."),
  "source-concept": rule("bundle", "plan", "Every cited source id has a sources/<id>.md concept."),
} as const satisfies Record<string, Rule>;

export type RuleId = keyof typeof RULES;
