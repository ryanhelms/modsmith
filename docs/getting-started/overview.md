---
type: Overview
title: Modsmith Overview
description: Claude Code plugin for researching, scaffolding, and validating Claude Code mods with a source-tiered OKF knowledge base and Mod Studio UI.
status: stable
tags: [overview, modsmith, claude-code, mods, okf]
generated:
  by: plugin-forge/0.4.0
  at: "2026-12-10T21:35:00Z"
stale_after: "2027-06-10T00:00:00Z"
---

# Modsmith Overview

**Modsmith** is a Claude Code plugin for building Claude Code mods. It pairs a source-tiered OKF 0.2 **Knowledge Base** (`knowledge/`, mounted read-only in this portal) with the `modsmith` MCP server that inspects live `$` APIs in your installed Claude Code build, searches claudemod.com and GitHub, scaffolds validated mods, and renders interactive MCP App views.

## Source Authority Order

Every Modsmith skill grounds answers in four strict tiers, labeling each fact with its source tier (`T1` engine types through `T5` community leads) and stability:

1. The `plugin-authoring` skill bundled with your installed Claude Code build (primary truth).
2. Modsmith's curated OKF `knowledge/` bundle (`kb_search`, `kb_read`).
3. Live build inspection (`api_lookup`, `api_drift`) against your exact Claude Code version.
4. Community mods and techniques as leads only (`search_mods`, `extract_technique`), always preserving license and attribution headers.

## Install

```bash
claude plugin marketplace add ryanhelms/marketplace
claude plugin install modsmith@ryanhelms
```

## Continue Reading

- Explore [Mod Studio](mod-studio.md) for the live `/mods` pane and commands.
- Browse all MCP tools and UI views in [MCP Tools & Views](../reference/mcp-tools-and-views.md).
- Switch to the **Knowledge Base** and **Skills & Commands** bundles in the sidebar to inspect all mounted OKF concepts, 10 topic skills, and 2 agents.
