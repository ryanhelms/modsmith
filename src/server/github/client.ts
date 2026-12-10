// Reads public GitHub data through Net. Works without a token for repos and
// files (GitHub allows 60 anonymous requests an hour); code search needs one.

import { type Net, NetError } from "../net.ts";
import type { Token } from "./auth.ts";
import { type RepoRef, joinRepoPath, repoSlug } from "./repo-ref.ts";

export class NeedsTokenError extends Error {
  constructor(what: string) {
    super(
      `${what} needs a GitHub token, and none was found (GITHUB_TOKEN, GH_TOKEN, gh, or a saved sign-in). Call github_login to sign in, or use a connected GitHub MCP server for this read.`,
    );
    this.name = "NeedsTokenError";
  }
}

/** Where GitHub gets its token: GitHubAuth locally; on the remote Worker, always none. */
export interface TokenSource {
  token(): Promise<Token | null>;
}

/** What a refused anonymous request adds, locally. The Worker passes its own. */
export const LOCAL_LIMIT_NOTE =
  "Without a token GitHub allows 60 requests an hour, and that limit is probably used up. Sign in with github_login for 5,000 an hour, or try again later.";

export interface GitHubOptions {
  /** Added to the error when GitHub answers 403 or 429 to a request made without a token. */
  limitNote?: string;
}

export interface RepoInfo {
  slug: string;
  defaultBranch: string;
  license: string | null;
  stars: number;
  description: string | null;
}

export interface TreeEntry {
  path: string;
  size: number;
}

export interface CodeHit {
  repo: string;
  path: string;
  url: string;
  sha: string;
  /** The matched snippets GitHub returned; [] when it returned none. */
  fragments: string[];
}

export class GitHub {
  readonly #net: Net;
  readonly #auth: TokenSource;
  readonly #limitNote: string;

  constructor(net: Net, auth: TokenSource, options: GitHubOptions = {}) {
    this.#net = net;
    this.#auth = auth;
    this.#limitNote = options.limitNote ?? LOCAL_LIMIT_NOTE;
  }

  /** A 403 or 429 to a request without a token is almost always GitHub's anonymous limit: say so. */
  #limited(error: unknown, authed: boolean): unknown {
    if (authed || !(error instanceof NetError) || (error.status !== 403 && error.status !== 429)) return error;
    return new NetError(`${error.message}. ${this.#limitNote}`, error.status);
  }

  async #headers(): Promise<Record<string, string>> {
    const h: Record<string, string> = { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
    const t = await this.#auth.token();
    if (t) h["Authorization"] = `Bearer ${t.value}`;
    return h;
  }

  async #api<T>(path: string, accept?: string): Promise<T> {
    const headers = await this.#headers();
    if (accept) headers["Accept"] = accept;
    try {
      const r = await this.#net.get(`https://api.github.com${path}`, { headers });
      return JSON.parse(r.text) as T;
    } catch (error) {
      throw this.#limited(error, headers["Authorization"] !== undefined);
    }
  }

  async repo(r: RepoRef): Promise<RepoInfo> {
    const j = await this.#api<{
      full_name: string;
      default_branch: string;
      stargazers_count: number;
      description: string | null;
      license: { spdx_id?: string | null; name?: string | null } | null;
    }>(`/repos/${r.owner}/${r.repo}`);
    const spdx = j.license?.spdx_id && j.license.spdx_id !== "NOASSERTION" ? j.license.spdx_id : null;
    return {
      slug: j.full_name,
      defaultBranch: j.default_branch,
      license: spdx ?? j.license?.name ?? null,
      stars: j.stargazers_count,
      description: j.description,
    };
  }

  /** The full commit sha a ref (branch, tag or sha) points at. */
  async commit(r: RepoRef, ref: string): Promise<string> {
    const j = await this.#api<{ sha: string }>(`/repos/${r.owner}/${r.repo}/commits/${encodeURIComponent(ref)}`);
    return j.sha;
  }

  /** Files under the ref's folder at a commit, paths relative to that folder. */
  async tree(r: RepoRef, sha: string): Promise<{ files: TreeEntry[]; truncated: boolean }> {
    const j = await this.#api<{ tree: { path: string; type: string; size?: number }[]; truncated: boolean }>(
      `/repos/${r.owner}/${r.repo}/git/trees/${sha}?recursive=1`,
    );
    const prefix = r.path ? `${r.path}/` : "";
    const files = j.tree
      .filter((e) => e.type === "blob" && e.path.startsWith(prefix))
      .map((e) => ({ path: e.path.slice(prefix.length), size: e.size ?? 0 }));
    return { files, truncated: j.truncated };
  }

  /** One file below the ref's folder, at a commit. Null when it does not exist. */
  async file(r: RepoRef, sha: string, file: string): Promise<string | null> {
    const full = joinRepoPath(r.path, file);
    if (full === null) throw new NetError(`The path ${file} climbs out of the mod's folder.`);
    try {
      const res = await this.#net.get(`https://raw.githubusercontent.com/${r.owner}/${r.repo}/${sha}/${full.split("/").map(encodeURIComponent).join("/")}`);
      return res.text;
    } catch (error) {
      if (error instanceof NetError && error.status === 404) return null;
      throw this.#limited(error, false);
    }
  }

  /** The author of the newest commit that touched a file, as GitHub names them. */
  async fileAuthor(r: RepoRef, sha: string, file: string): Promise<string | null> {
    const full = joinRepoPath(r.path, file);
    if (full === null) return null;
    const j = await this.#api<{ author: { login?: string } | null; commit: { author: { name?: string } | null } }[]>(
      `/repos/${r.owner}/${r.repo}/commits?sha=${sha}&path=${encodeURIComponent(full)}&per_page=1`,
    );
    const c = j[0];
    return c?.author?.login ? `@${c.author.login}` : (c?.commit.author?.name ?? null);
  }

  /** GitHub code search. Needs a token; GitHub allows about 10 searches a minute. */
  async searchCode(query: string, perPage = 30): Promise<{ total: number; hits: CodeHit[] }> {
    const t = await this.#auth.token();
    if (!t) throw new NeedsTokenError("GitHub code search");
    // Text matches let the caller keep only hits that contain the literal
    // pattern: code search drops punctuation such as . $ ' : ( ) from queries.
    const j = await this.#api<{
      total_count: number;
      items: { path: string; html_url: string; sha: string; repository: { full_name: string }; text_matches?: { fragment: string }[] }[];
    }>(`/search/code?q=${encodeURIComponent(query)}&per_page=${perPage}`, "application/vnd.github.text-match+json");
    return {
      total: j.total_count,
      hits: j.items.map((i) => ({ repo: i.repository.full_name, path: i.path, url: i.html_url, sha: i.sha, fragments: (i.text_matches ?? []).map((m) => m.fragment) })),
    };
  }
}

export { repoSlug };
