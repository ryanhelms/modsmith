---
type: Guide
title: Mod Studio
description: Interactive /mods pane, slash commands, GitHub status line, and automatic non-blocking post-edit mod validation.
status: stable
tags: [mod-studio, pane, commands, validation]
generated:
  by: plugin-forge/0.4.0
  at: "2026-12-10T21:35:00Z"
stale_after: "2027-06-10T00:00:00Z"
---

# Mod Studio

Modsmith ships as a Claude Code mod itself (`hooks/register.tsx`), adding a live multi-tab pane, status line, slash commands, and non-blocking post-edit validation — communicating with its MCP server exclusively via `$.mcp` (`plugin:modsmith:modsmith`).

## The `/mods` Pane

Open Mod Studio in terminal or desktop with `/mods`:

| Tab | Purpose |
| :--- | :--- |
| **Search** | Search claudemod.com results live and open any mod card |
| **Mod** | Inspect description, license, access, install commands, and save techniques as ideas |
| **Ideas** | Cross-session saved techniques list |
| **Build** | Track the active mod folder and re-run `validate_mod` on demand |
| **API** | Inspect any `$` noun, method, event, or type from your installed build (tagged `T1`) |

## Slash Commands

| Command | Purpose |
| :--- | :--- |
| `/mods <words>` | Open Mod Studio directly on Search |
| `/mod-new <folder> <name> [command\|pane\|guard\|status]` | Scaffold and strictly validate a new mod |
| `/mod-idea <idea>` | Save a technique or idea into the Ideas tab |
| `/mod-kb-refresh` | Check whether your installed Claude Code mod API has drifted past Modsmith's knowledge base |

## Post-Edit Validation

Whenever `.ts` or `.tsx` files under a mod's `hooks/` folder are edited, Mod Studio runs `validate_mod` two seconds after edits settle and surfaces results cleanly in the Build tab and tool row without blocking or modifying tool calls.

See [Modsmith Overview](overview.md) and [MCP Tools & Views](../reference/mcp-tools-and-views.md).
