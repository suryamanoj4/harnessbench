import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { runCleanup } from "./cleanup.js";
import { findExecutable } from "./harnesses.js";
import { parseUsage, runProcess, truncate, writeFileEnsuring } from "./util.js";
import type { HarnessManifest, TokenUsage } from "./types.js";

export interface DoctorCheck {
  id: string;
  label: string;
  status: "pass" | "warn" | "fail";
  detail: string;
}

export interface DoctorReport {
  harness: HarnessManifest;
  source: string;
  ok: boolean;
  checks: DoctorCheck[];
  response?: string | undefined;
  durationMs?: number | undefined;
  usage?: TokenUsage | undefined;
}

function check(
  id: string,
  label: string,
  status: DoctorCheck["status"],
  detail: string,
): DoctorCheck {
  return { id, label, status, detail };
}

const PROBE = "Reply with the single word READY. Do not use any tools or modify files.";

/**
 * Check the plumbing before spending a full suite: the binary resolves, the
 * version command works, and one prompt completes. This is intentionally much
 * smaller than a task.
 */
export async function diagnose(manifest: HarnessManifest, source: string): Promise<DoctorReport> {
  const checks: DoctorCheck[] = [];
  const binary = manifest.command[0];
  if (!binary) {
    return {
      harness: manifest,
      source,
      ok: false,
      checks: [check("command", "command", "fail", "manifest command is empty")],
    };
  }

  const executable = findExecutable(binary);
  if (!executable) {
    checks.push(check("executable", "executable", "fail", `${binary} was not found on PATH`));
  } else {
    checks.push(check("executable", "executable", "pass", executable));
    const version = await runProcess(executable, ["--version"], {
      cwd: process.cwd(),
      env: process.env,
      timeoutMs: 20_000,
    });
    const output = `${version.stdout}\n${version.stderr}`.trim();
    if (version.exitCode === 0 && output.length > 0) {
      checks.push(check("version", "version", "pass", truncate(output, 300).replaceAll("\n", " ")));
    } else {
      checks.push(
        check(
          "version",
          "version",
          "warn",
          version.timedOut ? "timed out" : `exit ${version.exitCode ?? "unknown"}${output ? `: ${truncate(output, 200)}` : ""}`,
        ),
      );
    }
  }

  const smokeRoot = await mkdtemp(path.join(tmpdir(), "harnessbench-doctor-"));
  const smokeDir = path.join(smokeRoot, "workspace");
  try {
    await writeFileEnsuring(path.join(smokeDir, "README.md"), "# Doctor probe\n");
    const args = [...manifest.command.slice(1)];
    let stdin = "";
    if ((manifest.promptMode ?? "stdin") === "arg") {
      args.push(PROBE);
    } else {
      stdin = PROBE;
    }
    const started = Date.now();
    const result = await runProcess(executable ?? binary, args, {
      cwd: smokeDir,
      env: { ...process.env, ...(manifest.env ?? {}) },
      stdin,
      timeoutMs: Math.min(manifest.timeoutMs ?? 600_000, 240_000),
    });
    const response = (result.stdout.trim() || result.stderr.trim());
    const usage = parseUsage(`${result.stdout}\n${result.stderr}`, manifest.usagePattern, stdin.length, response.length);
    const durationMs = Date.now() - started;

    if (result.timedOut) {
      checks.push(check("smoke", "smoke prompt", "fail", `timed out after ${(durationMs / 1000).toFixed(1)}s`));
    } else if (result.exitCode !== 0) {
      checks.push(
        check("smoke", "smoke prompt", "fail", `exit ${result.exitCode ?? "unknown"}: ${truncate(result.stderr.trim(), 400)}`),
      );
    } else if (response.length === 0) {
      checks.push(check("smoke", "smoke prompt", "fail", "completed without any output"));
    } else if (/\bREADY\b/i.test(response)) {
      checks.push(check("smoke", "smoke prompt", "pass", `${(durationMs / 1000).toFixed(1)}s · ${truncate(response, 160).replaceAll("\n", " ")}`));
    } else {
      checks.push(
        check(
          "smoke",
          "smoke prompt",
          "warn",
          `${(durationMs / 1000).toFixed(1)}s · replied without READY: ${truncate(response, 200).replaceAll("\n", " ")}`,
        ),
      );
    }

    if (manifest.cleanupCommand && manifest.cleanupCommand.length > 0) {
      const cleanup = await runCleanup(manifest, {
        cwd: smokeDir,
        env: {
          ...process.env,
          ...(manifest.env ?? {}),
          HB_WORKSPACE: smokeDir,
          HB_PROJECT: smokeDir,
          HB_STATE_DIR: path.join(smokeRoot, "state"),
          HB_RUN_ROOT: smokeRoot,
          HB_TASK_ID: "doctor",
          HB_REP: "1",
          HB_CLEANUP: "1",
        },
      });
      if (cleanup.attempted) {
        const failed = cleanup.timedOut || cleanup.exitCode !== 0;
        checks.push(
          check(
            "cleanup",
            "session cleanup",
            failed ? "warn" : "pass",
            failed
              ? `exit ${cleanup.exitCode ?? "unknown"}${cleanup.output ? `: ${truncate(cleanup.output, 200)}` : ""}`
              : `${cleanup.durationMs}ms`,
          ),
        );
      }
    }

    return {
      harness: manifest,
      source,
      ok: !checks.some((entry) => entry.status === "fail"),
      checks,
      response,
      durationMs,
      usage,
    };
  } finally {
    await rm(smokeRoot, { recursive: true, force: true });
  }
}

export function formatDoctor(report: DoctorReport): string {
  const lines = [`HarnessBench doctor · ${report.harness.id} (${report.source})`, ""];
  for (const entry of report.checks) {
    const mark = entry.status === "pass" ? "ok  " : entry.status === "warn" ? "warn" : "FAIL";
    lines.push(`  ${mark}  ${entry.label}: ${entry.detail}`);
  }
  if (report.usage) {
    lines.push("", `Estimated tokens: ${report.usage.total.toLocaleString()}${report.usage.estimated ? " (approx.)" : ""}`);
  }
  lines.push("", report.ok ? "Doctor passed." : "Doctor found a blocking problem.");
  return `${lines.join("\n")}\n`;
}
