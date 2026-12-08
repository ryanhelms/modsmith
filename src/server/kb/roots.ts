// Vendored from ryanhelms/mcp-app-developer src/server/kb/roots.ts (mcpapp-developer 0.1.0), copied 2026-12-08.
// Where the write tools may write, and the guard that keeps them out of the
// installed plugin.
//
// Writes go to MCP_APPS_KB_WRITE_ROOT when it is set (a checkout's knowledge/
// folder), and otherwise to the overlay, ~/.config/mcp-app-developer/kb/.
// Never under the installed plugin: an update replaces it, and with it every
// write. The guard compares real paths, resolved through every symbolic link,
// so a link cannot route a write around it.
import { realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";

import type { LayerSource } from "./knowledge-base.js";

export const WRITE_ROOT_ENV = "MCP_APPS_KB_WRITE_ROOT";
export const OVERLAY_ROOT_ENV = "MCP_APPS_KB_OVERLAY_ROOT";
export const FETCH_TIMEOUT_ENV = "MCP_APPS_KB_FETCH_TIMEOUT_MS";
/** "off" registers no write tool at all: a read-only docs server. The overlay is still read. */
export const WRITES_ENV = "MCP_APPS_KB_WRITES";

/** Whether the write tools are registered: on unless MCP_APPS_KB_WRITES is "off". */
export const writesEnabled = (env: NodeJS.ProcessEnv): boolean => env[WRITES_ENV]?.trim().toLowerCase() !== "off";

/** The default overlay, as the plan names it. */
export const defaultOverlayRoot = (): string => join(homedir(), ".config", "mcp-app-developer", "kb");

export interface WriteConfig {
  /** MCP_APPS_KB_WRITE_ROOT, absolute, or null when it is not set. */
  writeRoot: string | null;
  /** The overlay: MCP_APPS_KB_OVERLAY_ROOT, else ~/.config/mcp-app-developer/kb. Always read; written when there is no write root. */
  overlayRoot: string;
  /** Folders no write may reach: the installed plugin root, CLAUDE_PLUGIN_ROOT, and the shipped bundle. */
  protectedRoots: string[];
  /** How long kb_add_source waits for a page, in milliseconds. */
  fetchTimeoutMs: number;
}

const DEFAULT_FETCH_TIMEOUT_MS = 10_000;

const absolute = (p: string): string => (isAbsolute(p) ? resolve(p) : resolve(process.cwd(), p));

/** Reads the write configuration from the environment. Nothing in it is required. */
export function writeConfigFromEnv(env: NodeJS.ProcessEnv, places: { pluginRoot: string; knowledgeRoot: string }): WriteConfig {
  const set = (name: string): string | null => {
    const v = env[name]?.trim();
    return v ? v : null;
  };
  const writeRoot = set(WRITE_ROOT_ENV);
  const overlay = set(OVERLAY_ROOT_ENV);
  const pluginEnv = set("CLAUDE_PLUGIN_ROOT");
  const timeout = Number(set(FETCH_TIMEOUT_ENV));
  return {
    writeRoot: writeRoot ? absolute(writeRoot) : null,
    overlayRoot: overlay ? absolute(overlay) : defaultOverlayRoot(),
    protectedRoots: [places.pluginRoot, ...(pluginEnv ? [absolute(pluginEnv)] : []), places.knowledgeRoot].map(absolute),
    fetchTimeoutMs: Number.isFinite(timeout) && timeout > 0 ? Math.min(timeout, 60_000) : DEFAULT_FETCH_TIMEOUT_MS,
  };
}

/**
 * The layers the reads merge over the shipped bundle, in order: the overlay,
 * then the write root, so the root being written always wins. Both are
 * optional: a folder nobody has written to yet is skipped.
 */
export function readLayers(config: WriteConfig): LayerSource[] {
  return [
    { origin: "local", root: config.overlayRoot, optional: true },
    ...(config.writeRoot ? [{ origin: "local" as const, root: config.writeRoot, optional: true }] : []),
  ];
}

/** Where writes go now: the write root when set, else the overlay. */
export interface Target {
  kind: "write-root" | "overlay";
  root: string;
}

export const targetOf = (config: WriteConfig): Target =>
  config.writeRoot ? { kind: "write-root", root: config.writeRoot } : { kind: "overlay", root: config.overlayRoot };

/** "the write root /x (MCP_APPS_KB_WRITE_ROOT)" or "the local overlay /y". */
export const describeTarget = (t: Target): string =>
  t.kind === "write-root" ? `the write root ${t.root} (${WRITE_ROOT_ENV})` : `the local overlay ${t.root}`;

/**
 * The real path of `path`, resolved through every symbolic link, even when the
 * path does not exist yet: the deepest part that exists is resolved, and the
 * rest is joined on. A dangling link resolves to its own path, which is what a
 * rename over it replaces.
 */
export async function realPathOf(path: string): Promise<string> {
  const abs = absolute(path);
  try {
    return await realpath(abs);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    const parent = dirname(abs);
    if (parent === abs) return abs;
    return join(await realPathOf(parent), basename(abs));
  }
}

// macOS and Windows file systems ignore case by default; comparing without it
// errs towards refusing, which is the safe direction for a guard.
const fold = (p: string): string => (process.platform === "darwin" || process.platform === "win32" ? p.toLowerCase() : p);

/** Whether `child` is `parent` or inside it. Both are real, absolute paths. */
export function isInside(child: string, parent: string): boolean {
  const c = fold(child);
  const p = fold(parent.endsWith(sep) ? parent.slice(0, -1) : parent);
  return c === p || c.startsWith(p + sep);
}

export class WriteRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WriteRefused";
  }
}

/** Refuses any path that is, or resolves into, a protected root, or that resolves outside the target root. */
export class WriteGuard {
  private protectedReal: Promise<string[]> | null = null;

  constructor(private readonly config: WriteConfig) {}

  private protectedRoots(): Promise<string[]> {
    // Resolved once: the installed plugin does not move while the server runs.
    this.protectedReal ??= Promise.all(this.config.protectedRoots.map(realPathOf));
    return this.protectedReal;
  }

  /** Throws WriteRefused when the target root may not be written. */
  async checkRoot(target: Target): Promise<void> {
    const real = await realPathOf(target.root);
    for (const p of await this.protectedRoots()) {
      if (isInside(real, p)) {
        throw new WriteRefused(`${describeTarget(target)} resolves to ${real}, which is inside the installed plugin (${p}). An update replaces the installed plugin, so writes never go there. Point ${target.kind === "write-root" ? WRITE_ROOT_ENV : OVERLAY_ROOT_ENV} somewhere else.`);
      }
      if (isInside(p, real)) {
        throw new WriteRefused(`${describeTarget(target)} resolves to ${real}, which contains the installed plugin (${p}). Point it at a knowledge folder of its own.`);
      }
    }
  }

  /** Throws WriteRefused unless `file` resolves inside the target root and outside every protected root. */
  async checkFile(target: Target, file: string): Promise<string> {
    const real = await realPathOf(file);
    for (const p of await this.protectedRoots()) {
      if (isInside(real, p)) {
        throw new WriteRefused(`${file} resolves to ${real}, which is inside the installed plugin (${p}). Writes never go there; a symbolic link in ${target.root} points into it.`);
      }
    }
    const root = await realPathOf(target.root);
    if (!isInside(real, root)) {
      throw new WriteRefused(`${file} resolves to ${real}, outside ${describeTarget(target)}, through a symbolic link.`);
    }
    return real;
  }
}
