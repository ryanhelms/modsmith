---
description: Starting a mod with scaffold_mod (what /mod-new calls) gives a mod that passes claude plugin validate --strict and claude plugin test.
tags: [build]
max_turns: 14
timeout_seconds: 420
allowed_tools: [Read, Glob, Grep, Skill, ToolSearch, mcp__plugin_modsmith_modsmith__scaffold_mod, mcp__plugin_modsmith_modsmith__validate_mod, mcp__plugin_modsmith_modsmith__kb_search, mcp__plugin_modsmith_modsmith__kb_read]
---
Start a new Claude Code mod for me: a pane mod named focus-timer, in a new folder called focus-timer inside the current working directory, author "Eval Tester", description "A focus timer pane". Use /mod-new or modsmith's scaffold tool, whichever you can. Then check that it passes claude plugin validate --strict and claude plugin test, and tell me each result.
