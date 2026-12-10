import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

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

  it("takes GITHUB_TOKEN first, then gh, then the saved sign-in", async () => {
    const net = new Net({ fetch: fakeFetch({}).fetch });
    const gh = fakeExec({ "gh auth token": { stdout: "gho_fromgh\n" } });
    assert.equal((await new GitHubAuth({ env: { GITHUB_TOKEN: TOKEN }, exec: gh.exec, net }).token())?.source, "env");
    assert.equal((await new GitHubAuth({ env: {}, exec: gh.exec, net }).token())?.source, "gh");
    const keychain = fakeExec({ "security find-generic-password": { stdout: "gho_saved\n" } });
    const saved = await new GitHubAuth({ env: {}, exec: keychain.exec, net, platform: "darwin" }).token();
    assert.deepEqual(saved, { value: "gho_saved", source: "saved" });
    const none = await new GitHubAuth({ env: {}, exec: fakeExec({}).exec, net, platform: "linux", tokenFile: join(mkdtempSync(join(tmpdir(), "ms-")), "t") }).token();
    assert.equal(none, null);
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
