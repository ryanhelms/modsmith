# modsmith

A Claude Code plugin for building Claude Code mods.

It has a knowledge bundle on the mod platform, rated by source, and an MCP server, `modsmith`, that searches it, reads the mod types of your own Claude Code, searches claudemod.com and GitHub, and starts and checks new mods.

## Tools

| Group | Tools |
|---|---|
| Knowledge | `kb_search`, `kb_read`: concepts with a source tier (T1 engine types … T5 social posts) and a stability |
| Live API | `api_lookup`: a `$` method, event or type from your installed build · `api_drift`: what changed since the knowledge was written |
| Community | `search_mods`, `get_mod`, `browse_new`, `find_similar`: claudemod.com · `find_capability`: GitHub code search for mods using an API |
| Reuse | `mod_source`: a mod's files at a commit · `extract_technique`: code under an attribution header with its license |
| Build | `scaffold_mod`: a new mod that passes `claude plugin validate --strict` · `validate_mod` |
| GitHub | `github_status`, `github_login` |

## GitHub sign-in

modsmith looks for a token in this order and asks nothing unless all fail:

1. `GITHUB_TOKEN` or `GH_TOKEN`
2. `gh auth token`
3. its own saved sign-in (macOS Keychain, or `~/.config/modsmith/github-token` with mode 0600)

Repos and files load without a token. `find_capability` needs one, because GitHub code search does. `github_login` gives you the `gh auth login --web` command to run. Without `gh`, it runs GitHub's device flow when `MODSMITH_GITHUB_CLIENT_ID` names an OAuth App with device flow turned on.

## What it never does

- Request claudemod.com's `/api/`, `/auth/` or `/admin`, which its robots.txt disallows.
- Contact any host except www.claudemod.com, api.github.com, raw.githubusercontent.com and github.com.
- Show a token in an answer, error or log.
- Explain how to get around permission prompts, safety hooks, approval checks or the auto-mode classifier.

## Install

```bash
claude plugin marketplace add ryanhelms/marketplace
```

```bash
claude plugin install modsmith@ryanhelms
```

## Develop

Dependencies under `@ryanhelms/` come from GitHub Packages, which needs a token even for public packages. Use any GitHub token with `read:packages`:

```bash
NODE_AUTH_TOKEN=$(gh auth token) npm ci
```

```bash
npm run build
```

```bash
npm test
```

```bash
claude --plugin-dir .
```

Tests replay recorded responses and never touch the network. `src/api/manifest.json` lists the names in the mod types of the build the knowledge was written against; regenerate it from a local snapshot with `node scripts/api-manifest.ts <claude-code.d.ts> <build>`.

On every push to `main`, CI builds and tests the plugin. When the version in `.claude-plugin/plugin.json` changes, the vendor workflow opens a pull request in [ryanhelms/marketplace](https://github.com/ryanhelms/marketplace) with the built plugin.
