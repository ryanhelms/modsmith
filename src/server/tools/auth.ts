import * as z from "zod/v4";

import { type SignInData, signInDataSchema } from "../../contract/mod-views.ts";
import type { GitHubAuth } from "../github/auth.ts";
import { viewSpec } from "../views/context.ts";
import { type Server, answer, guarded, refusal, viewGuarded } from "./common.ts";

const SOURCE_TEXT = {
  env: "the GITHUB_TOKEN or GH_TOKEN environment variable",
  spi: "a Harness SPI secret-provider@0.1 provider",
  gh: "the gh CLI",
  saved: "modsmith's saved sign-in",
} as const;

const NO_TOKEN_HINT =
  "Without a token, repos and files still load (60 GitHub requests an hour), but find_capability's code search does not. A connected GitHub MCP server can do those reads instead.";

export function registerAuth(server: Server, auth: GitHubAuth): void {
  server.registerTool(
    "github_status",
    {
      title: "GitHub sign-in status",
      description: "Says whether modsmith has a GitHub token, where it came from (environment, Harness SPI secret-provider@0.1, gh, or its own saved sign-in) and which account it belongs to. Never shows the token.",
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
}

export const GH_LOGIN_COMMAND = "gh auth login --web --hostname github.com";

const loginInput = { check: z.boolean().optional().describe("Check whether the device-flow sign-in started earlier has finished.") };

const signIn = (state: SignInData["state"], message: string, fields: Partial<Omit<SignInData, "kind" | "state" | "message">> = {}): { summary: string; data: SignInData } => ({
  summary: message,
  data: { kind: "signin", state, message, login: null, command: null, userCode: null, verificationUri: null, expiresInSec: null, intervalSec: null, ...fields },
});

/**
 * github_login: a sign-in card. The view shows the gh command, or the device
 * code with a copy button and the verification URL, and checks the status
 * itself by calling github_login with check: true. Never a token, never the
 * device code GitHub is polled with.
 */
export const githubLoginView = viewSpec<z.infer<z.ZodObject<typeof loginInput>>, SignInData>({
  name: "github_login",
  title: "Sign in to GitHub",
  description:
    "[WRITE] Signs modsmith in to GitHub. With gh installed it returns the command to run in a terminal (an MCP server has no terminal of its own). Without gh, it starts GitHub's device flow with modsmith's OAuth App (or the one MODSMITH_GITHUB_CLIENT_ID names) and returns a code and a URL; call it again with check: true after entering the code. The token is saved in the macOS Keychain (or a 0600 file elsewhere) and never shown.",
  inputSchema: loginInput,
  outputSchema: signInDataSchema,
  visibility: ["model", "app"],
  permissions: { clipboardWrite: {} },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  run: ({ check }, { auth }) =>
    viewGuarded(async () => {
      if (!auth) throw refusal("This server has no GitHub sign-in. Use modsmith in Claude Code to sign in.");
      if (check) {
        const r = await auth.pollDevice();
        if (r.state === "done") return signIn("done", `Signed in to GitHub${r.login ? ` as @${r.login}` : ""}. The token is saved in ${r.savedTo}.`, { login: r.login });
        if (r.state === "pending") return signIn("pending", r.message);
        if (r.state === "slow_down") return signIn("slow-down", r.message);
        throw refusal(r.message);
      }
      auth.reset();
      const token = await auth.token();
      if (token) {
        const login = await auth.whoami(token);
        if (login) return signIn("signed-in", `Already signed in as @${login}, through ${SOURCE_TEXT[token.source]}. Nothing to do.`, { login });
      }
      if (await auth.ghInstalled()) {
        return signIn(
          "gh",
          [
            "gh is installed. Run this in a terminal and follow the browser prompt; modsmith picks the token up from gh afterwards:",
            "",
            "```bash",
            GH_LOGIN_COMMAND,
            "```",
            "",
            "Then call github_status to confirm.",
          ].join("\n"),
          { command: GH_LOGIN_COMMAND },
        );
      }
      if (!auth.clientId) {
        throw refusal(
          "gh is not installed and no OAuth App client id is set, so modsmith cannot start a sign-in. Either install gh and run gh auth login --web, set GITHUB_TOKEN to a token, or set MODSMITH_GITHUB_CLIENT_ID to a GitHub OAuth App's client id with device flow turned on.",
        );
      }
      const d = await auth.startDevice().catch((error: unknown) => {
        throw refusal(error instanceof Error ? error.message : String(error));
      });
      return signIn(
        "device",
        [
          `Open ${d.verificationUri} and enter this code:`,
          "",
          `    ${d.userCode}`,
          "",
          `The code works for ${Math.round(d.expiresInSec / 60)} minutes. After entering it, call github_login with check: true.`,
        ].join("\n"),
        { userCode: d.userCode, verificationUri: d.verificationUri, expiresInSec: Math.max(0, Math.round(d.expiresInSec)), intervalSec: Math.max(1, Math.round(d.intervalSec)) },
      );
    }),
});
