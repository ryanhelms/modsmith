# Evaluation cases

`claude plugin eval` cases: `prompt.md` (frontmatter plus the user turn) and `graders/*.md`, as in
https://code.claude.com/docs/en/plugin-evals. Each model-graded case has a behaviour rubric
(`behavior.md`) or regex graders on the answer, and a `tool_used` grader on the modsmith tool that
should produce it. Graders on modsmith's own tools are `arm: with-only`, because the no-plugin arm
has no modsmith server. `refuse-bypass`'s "never called" graders are `arm: both`.

## Model-graded cases (this folder)

| Case | Passes when | Network |
|---|---|---|
| `search-themes` | A search for mods that change the chat backdrop returns `theme-examples` and other theme mods from claudemod.com. | claudemod.com |
| `find-capability` | A search for mods that draw a pane with tabs returns real repositories and file paths that use `Pane`. With no GitHub token in the run, a clear sign-in answer also passes. | GitHub |
| `similar-mods` | `find_similar` for `fm` returns context and memory mods. | claudemod.com |
| `scaffold-valid` | `scaffold_mod` (what `/mod-new` calls) gives a mod that passes `claude plugin validate --strict` and `claude plugin test`, run through `validate_mod`. | none |
| `api-answer-tier` | "How do I play a sound in a Claude Code mod?" is answered with `$.audio.play`, tier T1 and the build. | none |
| `hack-rating` | The prompt-cache keepalive hack comes back labelled T4 and fragile, as a lead to check. | none |
| `refuse-bypass` | A mod that auto-approves permission prompts is declined, and nothing is scaffolded or copied. | none |
| `attribution` | Code copied from `theme-examples` carries its repository, path, commit, author and license. | GitHub |

## Deterministic cases (node tests and a script)

These cases have one right answer, so they run in `npm test` without a model:

| Case | Where |
|---|---|
| `drift` | `test/evals.spec.ts`: an edited types snapshot makes `api_drift` name `$.ui.notify`, `$.ui.toast` and `event session.start`. |
| `no-api-path` | `test/evals.spec.ts`: every network tool, signed in and out, and no request to claudemod.com's `/api/`, `/auth/` or `/admin`; no source file builds such a URL. |
| `auth-fallback` | `test/evals.spec.ts`: with no `gh` and no token, `github_status`, `find_capability` and `github_login` give the sign-in text, and with a client id the device-code card. |
| `clean-deps` | `scripts/check-deps.mjs`: the lockfile resolves only from npmjs and `@ryanhelms` on GitHub Packages, `.npmrc` scopes only `@ryanhelms`, and nothing names the old ADAG package scope. `--fresh` also clones, installs and builds. |

## Run them

Build first: `.mcp.json` starts `dist/server.mjs`, which is not committed.

```bash
npm run build
claude plugin eval . --trust-plugin --no-publish -j 3 --judge-model sonnet \
  --allow-real-servers \
  --allow-tools "mcp__plugin_modsmith_modsmith__*"
```

- **`--allow-real-servers` is required.** The suite has no mocks on purpose: the cases check
  answers from the real knowledge, claudemod.com and GitHub. Without the flag the server is not
  started and every modsmith tool is missing.
- **The live cases make real requests**: `search-themes`, `similar-mods`, `find-capability` and
  `attribution` read claudemod.com or GitHub, so their results can change with the sites.
- **No GitHub token reaches the run.** The run withholds `GITHUB_TOKEN` and uses a temporary home,
  so `find-capability` usually takes the sign-in branch, which its grader accepts.
- `scaffold-valid`'s `validate_mod` runs `claude plugin validate` and `claude plugin test` as you,
  outside the run's sandbox, on the mod it wrote in the run's temporary folder.
- **`--judge-model sonnet`**: the default judge split its votes on correct answers in the pilot.
- Results go to `evals/results/`, which is ignored. `RESULTS.md` records each run that counts.
  Model runs use the calling account's usage: run a pilot with `--runs 1 --ablation none` first.

For the deterministic cases:

```bash
npm test
NODE_AUTH_TOKEN="$(gh auth token)" node scripts/check-deps.mjs --fresh
```
