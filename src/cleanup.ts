import { runProcess } from "./util.js";
import type { HarnessManifest } from "./types.js";

export interface CleanupResult {
  attempted: boolean;
  exitCode: number | null;
  timedOut: boolean;
  durationMs: number;
  output: string;
}

export interface CleanupOptions {
  cwd: string;
  env: NodeJS.ProcessEnv;
}

/**
 * Run one cleanup command. Cleanup is deliberately best-effort: a failure is
 * reported but never changes the task score. The command is responsible for
 * deciding what to remove; the runner only supplies the directory and HB_*
 * environment.
 */
export async function runCleanup(
  manifest: HarnessManifest,
  options: CleanupOptions,
): Promise<CleanupResult> {
  const command = manifest.cleanupCommand;
  if (!command || command.length === 0) {
    return { attempted: false, exitCode: null, timedOut: false, durationMs: 0, output: "" };
  }
  const [binary, ...args] = command;
  if (!binary) {
    return { attempted: false, exitCode: null, timedOut: false, durationMs: 0, output: "" };
  }
  const result = await runProcess(binary, args, {
    cwd: options.cwd,
    env: options.env,
    timeoutMs: manifest.cleanupTimeoutMs ?? 60_000,
  });
  return {
    attempted: true,
    exitCode: result.exitCode,
    timedOut: result.timedOut,
    durationMs: result.durationMs,
    output: `${result.stdout}\n${result.stderr}`.trim(),
  };
}
