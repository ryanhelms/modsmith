import { execFile } from "node:child_process";

export interface ExecResult {
  code: number;
  stdout: string;
  stderr: string;
}

/** Runs a program with arguments (never a shell). Injected so tests decide what each command answers. */
export type Exec = (
  cmd: string,
  args: readonly string[],
  options?: { cwd?: string; timeoutMs?: number; input?: string; env?: Readonly<Record<string, string | undefined>> },
) => Promise<ExecResult>;

export const realExec: Exec = (cmd, args, options = {}) =>
  new Promise((resolve) => {
    const child = execFile(
      cmd,
      [...args],
      {
        cwd: options.cwd,
        timeout: options.timeoutMs ?? 60_000,
        maxBuffer: 8 * 1024 * 1024,
        env: options.env ? { ...process.env, ...options.env } : process.env,
      },
      (error, stdout, stderr) => {
        const code = error ? (typeof (error as { code?: unknown }).code === "number" ? ((error as { code: number }).code) : 127) : 0;
        resolve({ code, stdout: String(stdout), stderr: String(stderr) });
      },
    );
    if (options.input !== undefined) child.stdin?.end(options.input);
  });
