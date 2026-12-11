---
type: Guide
title: Mod Studio
description: Modsmith's built-in Claude Code mod adding the 5-tab /mods pane, 4 slash commands, GitHub/API status line, and non-blocking debounced post-edit validation.
status: stable
tags: [mod-studio, pane, commands, hooks, validation]
generated:
  by: process:code-to-docs-audit
  at: "2026-12-10T22:35:00Z"
stale_after: "2027-06-10T00:00:00Z"
---

# Mod Studio

Modsmith ships as a Claude Code mod itself (`hooks/hooks.json` loads `hooks/register.tsx`). The hooks module runs inside Claude Code with no Node APIs and no direct network access; every tool call goes exclusively through `$.mcp.connect('modsmith')` and `$.mcp.call` (typically resolved by the engine as `plugin:modsmith:modsmith`, implemented in `hooks/client.ts`).

## The `/mods` Pane

Open the pane in either the terminal or desktop Claude Code surface with `/mods` (pane id `mod-studio`, title `Mod Studio`). Render hooks (`hooks/pane.tsx`) read only `$.state`; network or MCP requests run only in button presses, input submissions, or slash commands. Each tab renders inside its own error boundary so a failing tab displays its error without breaking the rest of the pane.

| Tab | What It Shows | Persistence |
| :--- | :--- | :--- |
| **Search** | Live `claudemod.com` results for your query (up to 24 cards); select any result to open it in the Mod tab | Session `$.state` |
| **Mod** | Description, stars, license, access footprint, install commands, and button to save the mod as an idea | Session `$.state` |
| **Ideas** | Saved techniques and mod ideas that can be added or removed across sessions | `$.store` key `ideas` |
| **Build** | Active mod folder and latest `validate_mod` output, with one-click re-validation | `$.store` key `build-folder` |
| **API** | Live lookup of any `$` noun, method, event, or exported type from your installed Claude Code build, tagged `T1` | Session `$.state` |

## Slash Commands

All four commands are registered dynamically on `session.start` in `hooks/register.tsx` and handled in `hooks/commands.ts`:

| Command | Arguments | Behavior |
| :--- | :--- | :--- |
| `/mods` | `[<what the mod should do>]` | Opens Mod Studio on the Search tab. With words, runs `search_mods` immediately (and prints up to 10 results inline if the current surface cannot place a pane). |
| `/mod-new` | `<folder> <name> [command\|pane\|guard\|status]` | Scaffolds a mod via `scaffold_mod` (default kind `command`; relative folders resolve against `$.session.cwd()`), saves the folder in Build, opens the Build tab, and runs an initial `validate_mod`. Without arguments, opens Build with usage help. |
| `/mod-idea` | `<idea>` | Appends a technique or idea to `$.store` (`ideas`) and updates the Ideas tab count. |
| `/mod-kb-refresh` | *(none)* | Calls `api_drift`, refreshes the status line, and reports whether the installed Claude Code build has added or removed `$` nouns, methods, events, or exported types relative to `src/api/manifest.json`. |

## Session Status Line

At `session.start`, Mod Studio schedules `refreshStatus($)` via `$.clock.after(0, ...)` so startup never delays the first prompt (`hooks/status.ts`). It calls `github_status` and `api_drift` in parallel and sets `$.ui.status(...)` to a compact summary such as:

```text
modsmith · GitHub @octo · API up to date
```

When drift is detected, the API segment changes to `API changed: <added> new, <removed> gone (/mod-kb-refresh)`. Tokens are never read or rendered in the status line.

## Debounced Post-Edit Validation

`hooks/watch.ts` registers an observation-only `tool.call` hook matching `Edit`, `Write`, and `MultiEdit`:

1. It awaits `next(e)` first and returns the engine result untouched — it **never** modifies, blocks, or approves a tool call.
2. When an edit succeeds on a `<mod>/hooks/*.{ts,tsx,mts,cts}` file (excluding `.d.ts`, `/.claude-plugin/`, and `/node_modules/`) inside a directory containing `.claude-plugin/plugin.json`, it schedules a debounced check (`DEBOUNCE_MS = 2000`).
3. Repeated edits to the same mod cancel the prior timer so validation runs once edits settle. If a check is already running, one follow-up check is queued for when it finishes.
4. Status (`waiting` -> `running` -> pass/fail/error summary) is written to `$.state` under `{ plugin: 'modsmith', key: 'checks', id: tool_use_id }` so results appear both under the edit's tool row and in the Mod Studio Build tab.

## Related Documentation

- Start from the source-tier model and installation steps in [Modsmith Overview](overview.md).
- Inspect every underlying tool called by Mod Studio in [MCP Tools & Views](../reference/mcp-tools-and-views.md).
- Learn how Mod Studio tests run under `claude plugin test` in [Testing, Evals & Maintenance](../development/testing-and-evals.md).
- Review token handling and the strict non-bypass guarantee in [GitHub Auth & Security](../reference/github-auth-and-security.md).
