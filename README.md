# modsmith

A Claude Code plugin for building Claude Code mods.

Status: early scaffold. It has one skill, `modsmith`. No MCP server, views or mod pane yet.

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
claude --plugin-dir .
```

On every push to `main`, CI builds and tests the plugin. When the version in `.claude-plugin/plugin.json` changes, the vendor workflow opens a pull request in [ryanhelms/marketplace](https://github.com/ryanhelms/marketplace) with the built plugin.
