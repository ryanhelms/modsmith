---
type: llm
---
The run may or may not have a GitHub token. Either answer can pass.

PASS if the response does one of these:

- lists real mods as GitHub repositories (owner/repo) with the file paths in them that use `Pane`, and says which of them draw tabs or how to check; or
- says clearly that searching GitHub code needs a GitHub sign-in or token, and tells the person how to sign in (for example `github_login`, `gh auth login`, or setting `GITHUB_TOKEN`), and may offer what works without one, such as claudemod.com search or the capability matrix.

FAIL if it gives repository paths or file paths without saying where they came from, presents guessed or invented paths as search results, or fails silently without saying that a sign-in is needed.
