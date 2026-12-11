// The GitHub sign-in chain. Tried in order, with no prompt unless every step fails:
//
//   1. GITHUB_TOKEN or GH_TOKEN in the environment;
//   2. an optional Harness SPI `secret-provider@0.1` provider (when installed);
//   3. `gh auth token`, when gh is installed and signed in;
//   4. a token modsmith saved after its own device-flow sign-in
//      (the macOS Keychain, or ~/.config/modsmith/github-token with mode 0600 elsewhere);
//   5. none: github_login offers `gh auth login --web` to run in a terminal, or
//      GitHub's device flow (a code and a URL) through modsmith's own OAuth App.
//      MODSMITH_GITHUB_CLIENT_ID names a different OAuth App with device flow on.
//
// A stdio MCP server has no terminal, so it never runs `gh auth login` itself.
// It also cannot call another MCP server: when it has no token, its answers say
// that a connected GitHub MCP server can do the reads instead.
//
// No token ever appears in a tool answer, an error or a log line.

import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

import type { Exec } from "../exec.ts";
import { type Net, redact } from "../net.ts";
import { type InjectedSecretProvider, lookupGitHubTokenViaSpi } from "./spi-secret.ts";

export type TokenSource = "env" | "spi" | "gh" | "saved";

export interface Token {
  value: string;
  source: TokenSource;
}

export interface AuthOptions {
  env: Record<string, string | undefined>;
  exec: Exec;
  net: Net;
  platform?: NodeJS.Platform;
  /** Where the saved token lives off macOS. */
  tokenFile?: string;
  /** The OAuth App used when MODSMITH_GITHUB_CLIENT_ID is unset. Undefined means modsmith's own; null turns the device flow off. */
  defaultClientId?: string | null;
  /** Optional Harness SPI home override (used by tests to isolate from host providers). */
  spiHome?: string | null;
  /** Optional workspace root for `.harness-spi.json` binding resolution. */
  workspaceRoot?: string | null;
  /** Optional injected `secret-provider@0.1` provider for tests / IoC wiring. */
  secretProvider?: InjectedSecretProvider | null;
}

/**
 * modsmith's own GitHub OAuth App (owner: ryanhelms), with device flow on and
 * non-expiring tokens. A client id is public; the device flow needs no secret.
 */
export const MODSMITH_CLIENT_ID = "Ov23lioiA4r6SDhMsJcL";

const KEYCHAIN_SERVICE = "modsmith-github";

export interface DeviceStart {
  userCode: string;
  verificationUri: string;
  expiresInSec: number;
  intervalSec: number;
}

export class GitHubAuth {
  readonly #o: AuthOptions;
  #cached: Token | null | undefined;
  #device: { code: string; interval: number; expiresAt: number } | null = null;

  constructor(options: AuthOptions) {
    this.#o = options;
  }

  get #platform(): NodeJS.Platform {
    return this.#o.platform ?? process.platform;
  }

  get #tokenFile(): string {
    return this.#o.tokenFile ?? join(homedir(), ".config", "modsmith", "github-token");
  }

  get clientId(): string | null {
    const fromEnv = this.#o.env["MODSMITH_GITHUB_CLIENT_ID"]?.trim();
    if (fromEnv) return fromEnv;
    return this.#o.defaultClientId === undefined ? MODSMITH_CLIENT_ID : this.#o.defaultClientId;
  }

  /** Forget the cached answer, so the next call walks the chain again. */
  reset(): void {
    this.#cached = undefined;
  }

  async token(): Promise<Token | null> {
    if (this.#cached !== undefined) return this.#cached;
    this.#cached = await this.#find();
    return this.#cached;
  }

  async #find(): Promise<Token | null> {
    for (const name of ["GITHUB_TOKEN", "GH_TOKEN"]) {
      const v = this.#o.env[name]?.trim();
      if (v) return { value: v, source: "env" };
    }
    const spi = await lookupGitHubTokenViaSpi({
      env: this.#o.env,
      exec: this.#o.exec,
      spiHome: this.#o.spiHome,
      workspaceRoot: this.#o.workspaceRoot,
      injectedProvider: this.#o.secretProvider,
    });
    if (spi.ok) return { value: spi.token, source: "spi" };
    const gh = await this.#o.exec("gh", ["auth", "token"], { timeoutMs: 5_000 });
    if (gh.code === 0 && gh.stdout.trim()) return { value: gh.stdout.trim(), source: "gh" };
    const saved = await this.#readSaved();
    return saved ? { value: saved, source: "saved" } : null;
  }

  async ghInstalled(): Promise<boolean> {
    const r = await this.#o.exec("gh", ["--version"], { timeoutMs: 5_000 });
    return r.code === 0;
  }

  async #readSaved(): Promise<string | null> {
    if (this.#platform === "darwin") {
      const r = await this.#o.exec("security", ["find-generic-password", "-s", KEYCHAIN_SERVICE, "-w"], { timeoutMs: 5_000 });
      return r.code === 0 && r.stdout.trim() ? r.stdout.trim() : null;
    }
    try {
      return (await readFile(this.#tokenFile, "utf8")).trim() || null;
    } catch {
      return null;
    }
  }

  async #save(token: string): Promise<string> {
    if (this.#platform === "darwin") {
      // Through `security -i` on stdin, so the token never shows in the process list.
      const r = await this.#o.exec("security", ["-i"], { timeoutMs: 5_000, input: `add-generic-password -U -s ${KEYCHAIN_SERVICE} -a github -w ${token}\n` });
      if (r.code !== 0) throw new Error(redact(`Could not save the token in the Keychain: ${r.stderr.trim()}`));
      return "the macOS Keychain";
    }
    await mkdir(dirname(this.#tokenFile), { recursive: true });
    await writeFile(this.#tokenFile, `${token}\n`, { mode: 0o600 });
    await chmod(this.#tokenFile, 0o600);
    return this.#tokenFile;
  }

  /** The login the token belongs to, or null when GitHub refuses it. */
  async whoami(token: Token): Promise<string | null> {
    try {
      const r = await this.#o.net.get("https://api.github.com/user", {
        headers: { Authorization: `Bearer ${token.value}`, Accept: "application/vnd.github+json" },
        fresh: true,
      });
      const login = (JSON.parse(r.text) as { login?: unknown }).login;
      return typeof login === "string" ? login : null;
    } catch {
      return null;
    }
  }

  /** Starts GitHub's device flow, with modsmith's OAuth App or MODSMITH_GITHUB_CLIENT_ID's. */
  async startDevice(): Promise<DeviceStart> {
    const clientId = this.clientId;
    if (!clientId) throw new Error("No OAuth App client id is set (MODSMITH_GITHUB_CLIENT_ID), so the device flow is off.");
    const r = await this.#o.net.get("https://github.com/login/device/code", {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: clientId, scope: "" }).toString(),
    });
    const j = JSON.parse(r.text) as Record<string, unknown>;
    if (typeof j["device_code"] !== "string" || typeof j["user_code"] !== "string") {
      throw new Error(`GitHub refused the device flow: ${String(j["error_description"] ?? j["error"] ?? "no code returned")}`);
    }
    const interval = typeof j["interval"] === "number" ? j["interval"] : 5;
    const expires = typeof j["expires_in"] === "number" ? j["expires_in"] : 900;
    this.#device = { code: j["device_code"], interval, expiresAt: Date.now() + expires * 1000 };
    return {
      userCode: j["user_code"],
      verificationUri: typeof j["verification_uri"] === "string" ? j["verification_uri"] : "https://github.com/login/device",
      expiresInSec: expires,
      intervalSec: interval,
    };
  }

  /** Checks once whether the person finished the device flow. Saves the token when they have. */
  async pollDevice(): Promise<{ state: "done"; login: string | null; savedTo: string } | { state: "pending" | "slow_down" | "expired" | "denied" | "none"; message: string }> {
    const clientId = this.clientId;
    if (!this.#device || !clientId) return { state: "none", message: "No device sign-in is in progress. Call github_login to start one." };
    if (Date.now() > this.#device.expiresAt) {
      this.#device = null;
      return { state: "expired", message: "The code expired. Call github_login again for a new one." };
    }
    const r = await this.#o.net.get("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: clientId, device_code: this.#device.code, grant_type: "urn:ietf:params:oauth:grant-type:device_code" }).toString(),
    });
    const j = JSON.parse(r.text) as Record<string, unknown>;
    if (typeof j["access_token"] === "string") {
      this.#device = null;
      const savedTo = await this.#save(j["access_token"]);
      this.reset();
      const token = await this.token();
      return { state: "done", login: token ? await this.whoami(token) : null, savedTo };
    }
    const err = String(j["error"] ?? "");
    if (err === "authorization_pending") return { state: "pending", message: "Waiting for you to enter the code on GitHub." };
    if (err === "slow_down") return { state: "slow_down", message: "GitHub asked to check less often; try again in a few seconds." };
    if (err === "expired_token") {
      this.#device = null;
      return { state: "expired", message: "The code expired. Call github_login again for a new one." };
    }
    if (err === "access_denied") {
      this.#device = null;
      return { state: "denied", message: "The sign-in was cancelled on GitHub." };
    }
    return { state: "none", message: redact(`GitHub answered: ${String(j["error_description"] ?? err)}`) };
  }
}
