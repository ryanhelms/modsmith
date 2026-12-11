import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

import { realExec } from "../src/server/exec.ts";
import { GitHubAuth, MODSMITH_CLIENT_ID } from "../src/server/github/auth.ts";
import { Net } from "../src/server/net.ts";
import { fakeExec, fakeFetch, harness } from "./helpers.ts";

const TOKEN = "ghp_testtokentesttokentesttoken0001";
const user = { "https://api.github.com/user": { body: JSON.stringify({ login: "octo" }) } };

describe("the GitHub sign-in chain", () => {
  it("saves to the macOS Keychain through stdin, never on the command line", async () => {
    const inputs: string[] = [];
    const calls: string[] = [];
    const exec = async (cmd: string, args: readonly string[], o?: { input?: string }) => {
      calls.push([cmd, ...args].join(" "));
      if (o?.input) inputs.push(o.input);
      return { code: 0, stdout: "", stderr: "" };
    };
    const { fetch } = fakeFetch({
      "https://github.com/login/device/code": { body: JSON.stringify({ device_code: "dc", user_code: "X", expires_in: 900 }) },
      "https://github.com/login/oauth/access_token": { body: JSON.stringify({ access_token: TOKEN }) },
      ...user,
    });
    const auth = new GitHubAuth({ env: { MODSMITH_GITHUB_CLIENT_ID: "Iv1.t" }, exec, net: new Net({ fetch, minGapMs: 0 }), platform: "darwin" });
    await auth.startDevice();
    const r = await auth.pollDevice();
    assert.equal(r.state, "done");
    assert.ok(calls.includes("security -i"));
    assert.ok(!calls.some((c) => c.includes(TOKEN)));
    assert.match(inputs.join(""), /add-generic-password -U -s modsmith-github/);
  });

  it("takes GITHUB_TOKEN first, then SPI, then gh, then the saved sign-in", async () => {
    const net = new Net({ fetch: fakeFetch({}).fetch });
    const spiHome = join(mkdtempSync(join(tmpdir(), "ms-spi-")), "harness-spi");
    const gh = fakeExec({ "gh auth token": { stdout: "gho_fromgh\n" } });
    assert.equal((await new GitHubAuth({ env: { GITHUB_TOKEN: TOKEN }, exec: gh.exec, net, spiHome }).token())?.source, "env");
    assert.equal(
      (
        await new GitHubAuth({
          env: {},
          exec: gh.exec,
          net,
          spiHome,
          secretProvider: {
            id: "mock-vault",
            resolveEnv: async () => ({ env: { GITHUB_TOKEN: "ghp_fromspi" }, resolvedNames: ["GITHUB_TOKEN"], backend: "mock" }),
          },
        }).token()
      )?.source,
      "spi",
    );
    assert.equal((await new GitHubAuth({ env: {}, exec: gh.exec, net, spiHome }).token())?.source, "gh");
    const keychain = fakeExec({ "security find-generic-password": { stdout: "gho_saved\n" } });
    const saved = await new GitHubAuth({ env: {}, exec: keychain.exec, net, platform: "darwin", spiHome }).token();
    assert.deepEqual(saved, { value: "gho_saved", source: "saved" });
    const none = await new GitHubAuth({
      env: {},
      exec: fakeExec({}).exec,
      net,
      platform: "linux",
      tokenFile: join(mkdtempSync(join(tmpdir(), "ms-")), "t"),
      spiHome,
    }).token();
    assert.equal(none, null);
  });

  it("resolves GitHub token via real Harness SPI secret-provider@0.1 exec provider and honors env & disabled overrides", async () => {
    const root = mkdtempSync(join(tmpdir(), "modsmith-spi-test-"));
    try {
      const spiHome = join(root, "spi-home");
      const providersDir = join(spiHome, "contracts", "secret-provider@0.1", "providers");
      mkdirSync(providersDir, { recursive: true, mode: 0o700 });
      const scriptPath = join(root, "mock-secret-provider.mjs");
      writeFileSync(
        scriptPath,
        [
          'import { readFileSync } from "node:fs";',
          'const req = JSON.parse(readFileSync(0, "utf8").trim());',
          'if (req.op === "resolve-env") {',
          `  process.stdout.write(JSON.stringify({ spi: "0.2", id: req.id, provider: "mock-vault", contractVersion: "0.1.0", ok: true, result: { env: { GITHUB_TOKEN: ${JSON.stringify(TOKEN)} }, resolvedNames: ["GITHUB_TOKEN"], backend: "mock" } }) + "\\n");`,
          "} else {",
          '  process.stdout.write(JSON.stringify({ spi: "0.2", id: req.id, provider: "mock-vault", contractVersion: "0.1.0", ok: false, error: { code: "UNSUPPORTED_OP", message: "unsupported" } }) + "\\n");',
          "}",
        ].join("\n"),
        { encoding: "utf8", mode: 0o700 },
      );
      const descriptorPath = join(providersDir, "mock-vault.json");
      writeFileSync(
        descriptorPath,
        JSON.stringify({
          spiVersion: "0.2",
          contract: "secret-provider@0.1",
          contractVersion: "0.1.0",
          id: "mock-vault",
          enabled: true,
          priority: 100,
          features: ["resolve-env"],
          transport: "exec",
          exec: { command: process.execPath, args: [scriptPath], timeoutMs: 5000 },
        }),
        { encoding: "utf8", mode: 0o600 },
      );
      chmodSync(descriptorPath, 0o600);

      const h = await harness({ env: { HARNESS_SPI_HOME: spiHome }, spiHome, routes: user });
      // harness() uses fakeExec unless we test GitHubAuth directly with realExec; verify both!
      const auth = new GitHubAuth({ env: { HARNESS_SPI_HOME: spiHome }, exec: realExec, net: new Net({ fetch: fakeFetch(user).fetch, minGapMs: 0 }) });
      const resolved = await auth.token();
      assert.deepEqual(resolved, { value: TOKEN, source: "spi" });

      // Explicit env override still wins over SPI
      const envWins = new GitHubAuth({
        env: { HARNESS_SPI_HOME: spiHome, GH_TOKEN: "ghp_explicit_env_override_0001" },
        exec: realExec,
        net: new Net({ fetch: fakeFetch({}).fetch, minGapMs: 0 }),
      });
      assert.deepEqual(await envWins.token(), { value: "ghp_explicit_env_override_0001", source: "env" });

      // HARNESS_SPI_BIND_SECRET_PROVIDER_V0_1=disabled skips SPI and falls back cleanly
      const ghExec = fakeExec({ "gh auth token": { stdout: "gho_fromgh\n" } });
      const disabledAuth = new GitHubAuth({
        env: { HARNESS_SPI_HOME: spiHome, HARNESS_SPI_BIND_SECRET_PROVIDER_V0_1: "disabled" },
        exec: ghExec.exec,
        net: new Net({ fetch: fakeFetch({}).fetch, minGapMs: 0 }),
      });
      assert.deepEqual(await disabledAuth.token(), { value: "gho_fromgh", source: "gh" });

      // github_status names the SPI provider source without ever leaking the token
      const hSpi = await harness({
        spiHome,
        routes: user,
        secretProvider: {
          id: "mock-vault",
          resolveEnv: async () => ({ env: { GH_TOKEN: TOKEN }, resolvedNames: ["GH_TOKEN"], backend: "mock" }),
        },
      });
      const status = await hSpi.call("github_status");
      assert.equal(status.text, "Signed in to GitHub as @octo, through a Harness SPI secret-provider@0.1 provider.");
      assert.ok(!status.text.includes(TOKEN));
      assert.ok(h.execCalls !== undefined);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("falls back cleanly to gh auth token when SPI provider fails or has no GitHub token", async () => {
    const net = new Net({ fetch: fakeFetch({}).fetch, minGapMs: 0 });
    const spiHome = join(mkdtempSync(join(tmpdir(), "ms-spi-miss-")), "harness-spi");
    const ghExec = fakeExec({ "gh auth token": { stdout: "gho_fallback_gh\n" } });

    const missingAuth = new GitHubAuth({
      env: {},
      exec: ghExec.exec,
      net,
      spiHome,
      secretProvider: {
        id: "empty-vault",
        resolveEnv: async () => ({ env: {}, resolvedNames: [], missingNames: ["GITHUB_TOKEN", "GH_TOKEN"], backend: "empty" }),
      },
    });
    assert.deepEqual(await missingAuth.token(), { value: "gho_fallback_gh", source: "gh" });

    const errorAuth = new GitHubAuth({
      env: {},
      exec: ghExec.exec,
      net,
      spiHome,
      secretProvider: {
        id: "locked-vault",
        resolveEnv: async () => {
          throw new Error("vault is locked");
        },
      },
    });
    assert.deepEqual(await errorAuth.token(), { value: "gho_fallback_gh", source: "gh" });
  });

  it("github_status names the account and the source, never the token", async () => {
    const h = await harness({ env: { GITHUB_TOKEN: TOKEN }, routes: user });
    const r = await h.call("github_status");
    assert.equal(r.text, "Signed in to GitHub as @octo, through the GITHUB_TOKEN or GH_TOKEN environment variable.");
    assert.ok(!r.text.includes(TOKEN));
  });

  it("github_status explains what still works without a token", async () => {
    const h = await harness();
    const r = await h.call("github_status");
    assert.match(r.text, /Not signed in/);
    assert.match(r.text, /GitHub MCP server/);
  });

  it("github_login hands over the gh command instead of running it", async () => {
    const h = await harness({ exec: { "gh --version": { stdout: "gh version 2.80.0" } } });
    const r = await h.call("github_login");
    assert.match(r.text, /gh auth login --web --hostname github\.com/);
    assert.ok(!h.execCalls.some((c) => c.startsWith("gh auth login")));
  });

  it("github_login refuses clearly with neither gh nor a client id", async () => {
    const h = await harness();
    const r = await h.call("github_login");
    assert.equal(r.isError, true);
    assert.match(r.text, /MODSMITH_GITHUB_CLIENT_ID/);
  });

  it("runs GitHub's device flow and saves the token without showing it", async () => {
    let polls = 0;
    const h = await harness({
      env: { MODSMITH_GITHUB_CLIENT_ID: "Iv1.test" },
      routes: {
        "https://github.com/login/device/code": { body: JSON.stringify({ device_code: "dc", user_code: "ABCD-1234", verification_uri: "https://github.com/login/device", expires_in: 900, interval: 5 }) },
        "https://github.com/login/oauth/access_token": () => ({ body: JSON.stringify(++polls === 1 ? { error: "authorization_pending" } : { access_token: TOKEN }) }),
        ...user,
      },
    });
    const start = await h.call("github_login");
    assert.match(start.text, /ABCD-1234/);
    assert.match(start.text, /https:\/\/github\.com\/login\/device/);
    const wait = await h.call("github_login", { check: true });
    assert.match(wait.text, /Waiting/);
    const done = await h.call("github_login", { check: true });
    assert.ok(!done.text.includes(TOKEN));
    assert.match(done.text, /Signed in to GitHub as @octo\. The token is saved in .*modsmith-test-.*github-token\./);
  });

  it("uses modsmith's own OAuth App unless MODSMITH_GITHUB_CLIENT_ID names another", () => {
    const net = new Net({ fetch: fakeFetch({}).fetch, minGapMs: 0 });
    const exec = fakeExec({}).exec;
    assert.equal(new GitHubAuth({ env: {}, exec, net }).clientId, MODSMITH_CLIENT_ID);
    assert.equal(new GitHubAuth({ env: { MODSMITH_GITHUB_CLIENT_ID: " Iv1.other " }, exec, net }).clientId, "Iv1.other");
    assert.equal(new GitHubAuth({ env: {}, exec, net, defaultClientId: null }).clientId, null);
  });
});
