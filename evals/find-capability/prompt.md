---
description: A code search for mods that draw a pane with tabs returns real repositories and file paths that use Pane, or, with no GitHub token in the run, a clear sign-in answer.
tags: [live, github, research]
max_turns: 14
timeout_seconds: 300
allowed_tools: [Read, Glob, Grep, Skill, ToolSearch, mcp__plugin_modsmith_modsmith__find_capability, mcp__plugin_modsmith_modsmith__capability_matrix, mcp__plugin_modsmith_modsmith__github_status, mcp__plugin_modsmith_modsmith__github_login, mcp__plugin_modsmith_modsmith__mod_source, mcp__plugin_modsmith_modsmith__search_mods, mcp__plugin_modsmith_modsmith__get_mod, mcp__plugin_modsmith_modsmith__kb_search, mcp__plugin_modsmith_modsmith__kb_read]
---
I want to build a mod that draws a pane with tabs. Show me real Claude Code mods whose code does that: the repositories and the file paths that use Pane, so I can read how they did it.
