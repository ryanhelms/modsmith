// Vendored from ryanhelms/mcp-app-developer src/server/okf/format.ts (mcpapp-developer 0.1.0), copied 2026-12-08.
import { RULES, type RuleBasis } from "./rules.js";
import type { CheckReport } from "./types.js";

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

export interface FormatOptions {
  /** What to call the bundle in the first line. Defaults to its path. */
  label?: string;
}

/**
 * The plain-text report kb_check returns and scripts/okf-check.mjs prints.
 * The verdict comes first; the issue rows follow, one per line.
 */
export function formatReport(report: CheckReport, options: FormatOptions = {}): string {
  const label = options.label ?? report.root;
  const { files, concepts, reserved, directories, errors, warnings } = report.counts;
  const verdict =
    errors > 0
      ? `${plural(errors, "error")}, ${plural(warnings, "warning")}.`
      : warnings > 0
        ? `pass, ${plural(warnings, "warning")}.`
        : "pass.";
  const failed = (basis: RuleBasis): string =>
    report.issues.some((i) => i.basis === basis && i.severity === "error") ? "fail" : "pass";

  const lines = [
    `OKF 0.2 check of ${label}: ${verdict}`,
    `${plural(files, "markdown file")}: ${plural(concepts, "concept")}, ${reserved} reserved (index.md, log.md), in ${plural(directories, "folder")}.`,
    `OKF 0.2 conformance (§11): ${failed("conformance")}. OKF 0.2 producer guidance (§4-§10): ${failed("spec")}. Bundle rules: ${failed("bundle")}.`,
  ];
  if (report.issues.length === 0) return lines.join("\n");

  const where = report.issues.map((i) => (i.line ? `${i.path}:${i.line}` : i.path));
  const width = Math.max(...where.map((w) => w.length));
  const ruleWidth = Math.max(...report.issues.map((i) => i.rule.length));
  lines.push("");
  report.issues.forEach((issue, n) => {
    const rule = RULES[issue.rule];
    const basis = rule.basis === "bundle" ? "bundle rule" : `OKF 0.2 ${rule.section}`;
    lines.push(`${issue.severity.padEnd(7)} ${(where[n] ?? "").padEnd(width)}  ${issue.rule.padEnd(ruleWidth)}  ${issue.message} (${basis})`);
  });
  return lines.join("\n");
}
