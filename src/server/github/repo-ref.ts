/** A place in a GitHub repository: the repo, a ref (or null for the default branch) and a folder path ("" for the root). */
export interface RepoRef {
  owner: string;
  repo: string;
  ref: string | null;
  path: string;
}

const NAME = /^[A-Za-z0-9_.-]+$/;

/**
 * Reads "owner/repo", "https://github.com/owner/repo", or a monorepo folder
 * such as "https://github.com/anthropics/claude-plugins-official/tree/main/plugins/theme-examples".
 * A ref with a slash in it cannot be told apart from the path; the first segment is taken as the ref.
 */
export function parseRepoRef(input: string): RepoRef | null {
  let s = input.trim();
  s = s.replace(/^git\+/, "").replace(/\.git$/, "").replace(/\/+$/, "");
  const m = s.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/(.+)$/i);
  const rest = m ? m[1]! : s;
  const parts = rest.split("/").filter(Boolean);
  const [owner, repo, kind, ref, ...path] = parts;
  if (!owner || !repo || !NAME.test(owner) || !NAME.test(repo)) return null;
  if (!m && parts.length > 2) return null;
  if (kind === undefined) return { owner, repo, ref: null, path: "" };
  if ((kind === "tree" || kind === "blob") && ref) return { owner, repo, ref, path: path.join("/") };
  return null;
}

export const repoSlug = (r: RepoRef): string => `${r.owner}/${r.repo}`;

export function repoUrl(r: RepoRef): string {
  const base = `https://github.com/${r.owner}/${r.repo}`;
  return r.path || r.ref ? `${base}/tree/${r.ref ?? "HEAD"}${r.path ? `/${r.path}` : ""}` : base;
}

/** Joins a folder in the repo with a file path below it, refusing any path that climbs out. */
export function joinRepoPath(folder: string, file: string): string | null {
  const parts: string[] = folder ? folder.split("/") : [];
  for (const seg of file.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") return null;
    parts.push(seg);
  }
  return parts.join("/");
}
