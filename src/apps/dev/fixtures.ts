/* Sample data for the app tests: what the server's view tools answer. Shaped
 * by the contract in src/contract/mod-views.ts, so a field the server renames
 * fails the typecheck here. Not shipped: dev/ is not built into the app. */
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

import {
  APPS,
  type ApiData,
  type CompareData,
  type DriftData,
  type GalleryData,
  type MatrixData,
  type ModData,
  type SignInData,
  type TechniqueData,
  type ViewData,
  type ViewTool,
  viewUriOf,
} from "../../contract/mod-views.ts";

const SHA = "c089d18a459b7dbe7f9bef0b72051eff412c5f80";

export const GALLERY: GalleryData = {
  kind: "gallery",
  source: "search",
  title: "2 results from https://www.claudemod.com/browse?q=theme&category=mod:",
  query: "theme",
  category: "mod",
  page: 1,
  hasNext: true,
  rows: [
    {
      slug: "theme-examples",
      name: "Theme Examples",
      url: "https://claudemod.com/mods/theme-examples",
      stars: 49384,
      category: "Interface",
      badges: ["Official", "Interface"],
      access: "Reads Local Data: Draws UI, Reads files",
      summary: "Animated chat backdrops and frosted-glass panels.",
      author: null,
      published: null,
    },
    {
      slug: "red-code",
      name: "Red Code",
      url: "https://claudemod.com/mods/red-code",
      stars: 0,
      category: "Interface",
      badges: ["Interface"],
      access: "Draws UI",
      summary: "A pixel-art interface mod.",
      author: null,
      published: null,
    },
  ],
  notice: null,
};

export const EMPTY_GALLERY: GalleryData = { ...GALLERY, title: "claudemod.com has no mod entries matching that search.", rows: [], hasNext: false, notice: "claudemod.com has no mod entries matching that search." };

export const MOD: ModData = {
  kind: "mod",
  slug: "red-code",
  name: "Red Code",
  description: "A pixel-art interface mod for the Claude Code desktop app.",
  url: "https://claudemod.com/mods/red-code",
  repository: "https://github.com/lejoey50-coder/red-code",
  author: { name: "lejoey50-coder", url: "https://github.com/lejoey50-coder" },
  license: null,
  language: "TypeScript",
  category: "mod/interface",
  stars: 0,
  access: ["Draws UI"],
  scannedCommit: "39a382f",
  scannedCommitUrl: "https://github.com/lejoey50-coder/red-code/commit/39a382f",
  installCommands: ["claude plugin marketplace add lejoey50-coder/red-code", "claude plugin install red-code@red-code-mods"],
  tags: ["theme"],
  capabilities: { sha: SHA, methods: ["$.ui.toast"], events: ["tool.call"] },
};

export const COMPARE: CompareData = {
  kind: "compare",
  rows: [
    { slug: "theme-examples", found: true, error: null, name: "Theme Examples", url: "https://claudemod.com/mods/theme-examples", stars: 49384, license: "Apache-2.0", access: ["Draws UI"], category: "mod/interface", repository: "https://github.com/anthropics/x", language: "TypeScript" },
    { slug: "red-code", found: true, error: null, name: "Red Code", url: "https://claudemod.com/mods/red-code", stars: 0, license: null, access: ["Draws UI"], category: "mod/interface", repository: "https://github.com/lejoey50-coder/red-code", language: "TypeScript" },
    { slug: "no-such-mod", found: false, error: "claudemod.com answered 404", name: "no-such-mod", url: "https://claudemod.com/mods/no-such-mod", stars: null, license: null, access: [], category: null, repository: null, language: null },
  ],
};

export const MATRIX: MatrixData = {
  kind: "matrix",
  build: "2.1.337",
  filter: { noun: null, event: null, mod: null },
  nouns: [
    { name: "clock", mods: 2 },
    { name: "ui", mods: 1 },
  ],
  methods: [
    { name: "$.clock.every", mods: 2 },
    { name: "$.clock.now", mods: 1 },
    { name: "$.ui.toast", mods: 1 },
  ],
  events: [
    { name: "session.start", mods: 2 },
    { name: "tool.call", mods: 1 },
  ],
  total: 42,
  rows: [
    { slug: "fm", repo: "https://github.com/a/fm", sha: SHA, license: "MIT", methods: [0, 1, 2], events: [0, 1] },
    { slug: "pebrel", repo: "https://github.com/b/pebrel", sha: SHA, license: "GPL-3.0", methods: [0], events: [0] },
  ],
  notice: null,
};

export const TECHNIQUE: TechniqueData = {
  kind: "technique",
  repo: "octo/clock-mod",
  path: "hooks/register.ts",
  commit: SHA,
  url: `https://github.com/octo/clock-mod/blob/${SHA}/hooks/register.ts#L2-L3`,
  author: "@octo",
  license: null,
  licenseWarning: "none",
  warning: "Warning: this code has no license, so its author grants no right to reuse it.",
  fromLine: 2,
  toLine: 3,
  header: "// Copied from https://github.com/octo/clock-mod\n// License: NO LICENSE",
  code: "line two\nline three",
  page: null,
};

const signIn = (state: SignInData["state"], message: string, more: Partial<SignInData> = {}): SignInData => ({
  kind: "signin",
  state,
  message,
  login: null,
  command: null,
  userCode: null,
  verificationUri: null,
  expiresInSec: null,
  intervalSec: null,
  ...more,
});

export const SIGNIN_DEVICE = signIn("device", "Open https://github.com/login/device and enter this code: ABCD-1234", {
  userCode: "ABCD-1234",
  verificationUri: "https://github.com/login/device",
  expiresInSec: 900,
  intervalSec: 5,
});
export const SIGNIN_GH = signIn("gh", "gh is installed. Run this in a terminal.", { command: "gh auth login --web --hostname github.com" });
export const SIGNIN_PENDING = signIn("pending", "Waiting for you to enter the code on GitHub.");
export const SIGNIN_DONE = signIn("done", "Signed in to GitHub as @octo. The token is saved in the macOS Keychain.", { login: "octo" });

export const API: ApiData = {
  kind: "api",
  query: "$.ui",
  build: "9.9.9",
  knowledgeBuild: "9.9.8",
  path: "/fake/claude-code.d.ts",
  entry: { name: "$.ui", kind: "noun", declaration: "$.ui: { status, toast }", doc: "The interface.", drift: null },
  methods: [
    { name: "$.ui.status", kind: "method", declaration: "status: (text: string | undefined) => void;", doc: "Sets the status line.", drift: null },
    { name: "$.ui.toast", kind: "method", declaration: "toast: (text: string) => void;", doc: "Shows a toast.", drift: "added" },
  ],
  removed: ["$.ui.notify"],
};

export const DRIFT: DriftData = { kind: "drift", build: "9.9.10", knowledgeBuild: "9.9.9", path: "/fake/claude-code.d.ts", added: ["$.ui.notify", "event tool.done"], removed: ["$.ui.toast"] };

/** A tool result carrying view data, as the server's view tools answer. */
export function resultOf(data: ViewData, summary = `${data.kind} data for the view`): CallToolResult {
  return { content: [{ type: "text", text: summary }], structuredContent: data as unknown as Record<string, unknown> };
}

export const FAILED: CallToolResult = { isError: true, content: [{ type: "text", text: 'claudemod.com has no entry "nope".' }] };

const text = (t: string): CallToolResult => ({ content: [{ type: "text", text: t }] });

/** The sign-in checks the fake host answers, in order; tests may replace it. */
export const signInChecks: { queue: CallToolResult[] } = { queue: [] };

/** What the fake host answers for each tool the app may call. */
export const HANDLERS: Record<string, (args: Record<string, unknown>) => Promise<CallToolResult>> = {
  async search_mods(args) {
    return resultOf({ ...GALLERY, query: String(args.query ?? ""), page: Number(args.page ?? 1) });
  },
  async get_mod(args) {
    if (args.slug === "nope") return FAILED;
    return resultOf({ ...MOD, slug: String(args.slug), name: String(args.slug) });
  },
  async compare_mods() {
    return resultOf(COMPARE);
  },
  async capability_matrix(args) {
    return resultOf({ ...MATRIX, filter: { noun: null, event: typeof args.event === "string" ? args.event : null, mod: typeof args.mod === "string" ? args.mod : null } });
  },
  async api_lookup(args) {
    return resultOf({ ...API, query: String(args.name), entry: { ...API.entry, name: String(args.name) } });
  },
  async github_login(args) {
    if (args.check === true) return signInChecks.queue.shift() ?? resultOf(SIGNIN_PENDING);
    return resultOf(SIGNIN_DEVICE);
  },
  async mod_source(args) {
    return text(`2 files in ${String(args.mod)} @ c089d18a459b; license MIT:\nhooks/register.ts (40 B)\nREADME.md (10 B)`);
  },
  async find_capability() {
    return { isError: true, content: [{ type: "text", text: "find_capability needs a GitHub token: GitHub code search refuses anonymous requests." }] };
  },
  async github_status() {
    return text("Signed in to GitHub as @octo, through the gh CLI.");
  },
};

const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };

/** The tools as the server lists them, for the fake host's visibility rule. */
export const TOOLS = [
  ...APPS.mods.map((name) => ({
    name,
    ...(name === "github_login" ? { description: "[WRITE] Signs modsmith in to GitHub." } : {}),
    inputSchema: { type: "object" as const },
    annotations: name === "github_login" ? { ...readOnly, readOnlyHint: false } : readOnly,
    _meta: { ui: { resourceUri: viewUriOf(name as ViewTool), visibility: ["model", "app"] } },
  })),
  // Plain tools carry no _meta.ui: the spec's default visibility is ["model", "app"].
  ...["mod_source", "find_capability", "github_status"].map((name) => ({ name, inputSchema: { type: "object" as const }, annotations: readOnly })),
];
