---
type: Reference
title: MCP Tools & Views
description: Tool groups and interactive MCP App views exposed by the modsmith MCP server.
status: stable
tags: [reference, mcp, views, tools]
generated:
  by: plugin-forge/0.4.0
  at: "2026-12-10T21:35:00Z"
stale_after: "2027-06-10T00:00:00Z"
---

# MCP Tools & Views

## Tool Groups

| Group | Tools |
| :--- | :--- |
| **Knowledge** | `kb_search`, `kb_read` — query source-tiered (`T1`–`T5`) OKF concepts |
| **Live API** | `api_lookup`, `api_drift` — inspect `$` APIs in your installed build and detect drift |
| **Community** | `search_mods`, `get_mod`, `browse_new`, `compare_mods`, `find_similar`, `capability_matrix`, `find_capability` |
| **Reuse** | `mod_source`, `extract_technique` — retrieve source at an exact commit with license & attribution headers |
| **Build** | `scaffold_mod`, `validate_mod` — scaffold and strictly validate mods via `claude plugin validate --strict` |
| **GitHub** | `github_status`, `github_login` — inspect or authenticate GitHub access for higher rate limits |

## Interactive MCP App Views (`ui://mods/<view>/v1`)

All views are served from one single-file bundle (`dist/apps/mods.html`) while every tool also returns complete text output for non-UI hosts:

| View | Tools |
| :--- | :--- |
| **Mod gallery** | `search_mods`, `browse_new` |
| **Mod detail** | `get_mod` |
| **Compare** | `compare_mods` |
| **Capability matrix** | `capability_matrix` |
| **Technique viewer** | `extract_technique` |
| **Sign-in card** | `github_login` |
| **API explorer** | `api_lookup`, `api_drift` |

See [Modsmith Overview](../getting-started/overview.md) and [Mod Studio](../getting-started/mod-studio.md).
