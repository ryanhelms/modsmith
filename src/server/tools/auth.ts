import * as z from "zod/v4";

import type { GitHubAuth } from "../github/auth.ts";
import { type Server, answer, guarded, refuse } from "./common.ts";

const SOURCE_TEXT = { env: "the GITHUB_TOKEN or GH_TOKEN environment variable", gh: "the gh CLI", saved: "modsmith's saved sign-in" } as const;

const NO_TOKEN_HINT =
  "Without a token, repos and files still load (60 GitHub requests an hour), but find_capability's code search does not. A connected GitHub MCP server can do those reads instead.";

export function registerAuth(server: Server, auth: GitHubAuth): void {
  server.registerTool(
    "github_status",
    {
      title: "GitHub sign-in status",
      description: "Says whether modsmith has a GitHub token, where it came from (environment, gh, or its own saved sign-in) and which account it belongs to. Never shows the token.",
      inputSchema: {},
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async () =>
      guarded(async () => {
        auth.reset();
        const token = await auth.token();
        if (!token) return answer(`Not signed in to GitHub. ${NO_TOKEN_HINT} Call github_login to sign in.`);
        const login = await auth.whoami(token);
        if (!login) return answer(`A token from ${SOURCE_TEXT[token.source]} was found, but GitHub refused it. Call github_login to sign in again.`);
        return answer(`Signed in to GitHub as @${login}, through ${SOURCE_TEXT[token.source]}.`);
      }),
  );

  server.registerTool(
    "github_login",
    {
      title: "Sign in to GitHub",
      description:
        "Signs modsmith in to GitHub. With gh installed it returns the command to run in a terminal (an MCP server has no terminal of its own). Without gh, when an OAuth App client id is set in MODSMITH_GITHUB_CLIENT_ID, it starts GitHub's device flow and returns a code and a URL; call it again with check: true after entering the code. The token is saved in the macOS Keychain (or a 0600 file elsewhere) and never shown.",
      inputSchema: { check: z.boolean().optional().describe("Check whether the device-flow sign-in started earlier has finished.") },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async ({ check }) =>
      guarded(async () => {
        if (check) {
          const r = await auth.pollDevice();
          if (r.state === "done") return answer(`Signed in to GitHub${r.login ? ` as @${r.login}` : ""}. The token is saved in ${r.savedTo}.`);
          return r.state === "pending" || r.state === "slow_down" ? answer(r.message) : refuse(r.message);
        }
        auth.reset();
        const token = await auth.token();
        if (token) {
          const login = await auth.whoami(token);
          if (login) return answer(`Already signed in as @${login}, through ${SOURCE_TEXT[token.source]}. Nothing to do.`);
        }
        if (await auth.ghInstalled()) {
          return answer(
            [
              "gh is installed. Run this in a terminal and follow the browser prompt; modsmith picks the token up from gh afterwards:",
              "",
              "```bash",
              "gh auth login --web --hostname github.com",
              "```",
              "",
              "Then call github_status to confirm.",
            ].join("\n"),
          );
        }
        if (!auth.clientId) {
          return refuse(
            "gh is not installed and no OAuth App client id is set, so modsmith cannot start a sign-in. Either install gh and run gh auth login --web, set GITHUB_TOKEN to a token, or set MODSMITH_GITHUB_CLIENT_ID to a GitHub OAuth App's client id with device flow turned on.",
          );
        }
        const d = await auth.startDevice();
        return answer(
          [
            `Open ${d.verificationUri} and enter this code:`,
            "",
            `    ${d.userCode}`,
            "",
            `The code works for ${Math.round(d.expiresInSec / 60)} minutes. After entering it, call github_login with check: true.`,
          ].join("\n"),
        );
      }),
  );
}
