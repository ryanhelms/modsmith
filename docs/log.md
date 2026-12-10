# Documentation Log

## 2026-12-10

- Migrated canonical rulebook subscription to `ryanhelms/plugin-site-rulebook-hub` (`plugin-full` pack) and wired `.githooks/pre-commit` with `site/scripts/check-docs-precommit.mjs` (`check:rules`, `check:precommit`, `hooks:install`).
- Completed deep code-to-docs audit against `origin/main` (`v0.2.1`): expanded `docs/` with architecture (`server-and-worker.md`, `skills-and-agents.md`), security/auth reference (`github-auth-and-security.md`), and testing/evals playbook (`testing-and-evals.md`), and updated `overview.md`, `mod-studio.md`, `mcp-tools-and-views.md`, and `site/plugin.site.json` to match all 17 MCP tools, 9 MCP App view URIs, 10 skills, 2 agents, Mod Studio hooks, and the remote Cloudflare Worker.
- Mounted shipped OKF `knowledge/` (`kind: "okf"`, 199 concepts) and `skills/` + `agents/` (`kind: "plugin-components"`) read-only into `modsmith.helms.ai/docs` on `@ryanhelms/ui@0.16.0` and `@ryanhelms/docs@^0.2.1`.
