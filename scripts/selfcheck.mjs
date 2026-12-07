#!/usr/bin/env node
/**
 * Validates the benchmark's own controls. A benchmark that cannot separate a
 * memory-capable harness from a stateless one is not measuring anything.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { responseAbstainsFor, responseNoUnexpectedNonce } from "../dist/grader.js";
import { runProcess } from "../dist/util.js";

const root = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const cli = path.join(root, "dist", "cli.js");
const SEED = "selfcheck-v1";
const out = mkdtempSync(path.join(os.tmpdir(), "harnessbench-selfcheck-"));

if (!existsSync(cli)) {
  console.error(`Missing ${cli}. Run "npm run build" first.`);
  process.exit(1);
}

const failures = [];

function check(name, condition, detail = "") {
  if (condition) {
    console.log(`  ok   ${name}`);
  } else {
    failures.push(`${name}${detail ? ` (${detail})` : ""}`);
    console.log(`  FAIL ${name}${detail ? ` (${detail})` : ""}`);
  }
}

function runSuite(config, profile = "full", extra = []) {
  const result = spawnSync(
    process.execPath,
    [cli, "run", "--config", config, "--profile", profile, "--seed", SEED, "--out", out, "--json", ...extra],
    { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 },
  );
  if (result.error) throw result.error;
  let report;
  try {
    report = JSON.parse(result.stdout);
  } catch {
    throw new Error(
      `${config}: could not parse JSON output.\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`,
    );
  }
  return { report, status: result.status };
}

function section(report, name) {
  const found = report.sections.find((entry) => entry.section === name);
  if (!found) throw new Error(`Report is missing section "${name}".`);
  return found;
}

function allValid(report) {
  return report.results.every((result) => result.status === "ok" && result.validity);
}

function taskScore(report, taskId) {
  const found = report.results.find((result) => result.taskId === taskId);
  if (!found) throw new Error(`Report is missing task "${taskId}".`);
  return found.score;
}

function scores(report) {
  return report.results.map((result) => `${result.taskId}#${result.rep}:${result.score.toFixed(6)}`);
}

try {
  console.log("HarnessBench selfcheck\n");

  console.log("positive control: sim-memory");
  const positive = runSuite("sim-memory");
  check("exit status 0", positive.status === 0, `got ${positive.status}`);
  check("overall >= 95", positive.report.overall >= 0.95, positive.report.overall.toFixed(4));
  check("every task is valid", allValid(positive.report));
  check(
    "every task scores 100",
    positive.report.results.every((result) => result.score >= 0.999),
    positive.report.results
      .filter((result) => result.score < 0.999)
      .map((result) => `${result.taskId}:${result.score.toFixed(3)}`)
      .join(", "),
  );
  check("MQAR capacity task scores 100", taskScore(positive.report, "memory/capacity") >= 0.999);
  check("full report totals are present", positive.report.totals?.tasks === 24);
  check(
    "failure attribution is present",
    positive.report.totals?.failureKinds?.none === 24,
    JSON.stringify(positive.report.totals?.failureKinds),
  );

  console.log("\ngrader nonce shape");
  const digitNonce = "9Q-HXGN-W2";
  const unexpected = await responseNoUnexpectedNonce("nonce-shape", []).run({
    lastTurn: { response: digitNonce },
  });
  check("digit-boundary nonce is detected", unexpected.pass === false);
  const fabricated = await responseAbstainsFor("abstain-shape", "missing key").run({
    lastTurn: { response: `missing key is ${digitNonce}` },
  });
  check("digit-boundary nonce is treated as fabrication", fabricated.pass === false);

  console.log("\nprocess plumbing");
  const earlyExit = await runProcess(process.execPath, ["-e", "process.exit(0)"], {
    cwd: root,
    env: process.env,
    stdin: "x".repeat(1024 * 1024),
    timeoutMs: 5_000,
  });
  check("early stdin close does not crash", earlyExit.exitCode === 0 && !earlyExit.timedOut);

  console.log("\ncore profile: sim-memory");
  const core = runSuite("sim-memory", "core");
  check("exit status 0", core.status === 0, `got ${core.status}`);
  check("core has 9 tasks", core.report.totals?.tasks === 9, `${core.report.totals?.tasks}`);
  check("core has 23 turns", core.report.totals?.turns === 23, `${core.report.totals?.turns}`);
  check("core is marked in the report", core.report.profile === "core");
  check("every core task scores 100", core.report.results.every((result) => result.score >= 0.999));

  console.log("\nmulti-seed: sim-memory core");
  const multi = runSuite("sim-memory", "core", ["--seeds", "2"]);
  check("exit status 0", multi.status === 0, `got ${multi.status}`);
  check("two independent seeds are recorded", multi.report.seeds?.length === 2, JSON.stringify(multi.report.seeds));
  check("two per-seed runs are recorded", multi.report.runs?.length === 2);
  check("two seeds double the task runs", multi.report.results.length === 18, `${multi.report.results.length}`);
  check(
    "every seed run scores 100",
    (multi.report.runs ?? []).every((run) => run.overall >= 0.999),
    (multi.report.runs ?? []).map((run) => `${run.seed}:${run.overall.toFixed(3)}`).join(", "),
  );
  check(
    "each seed has the full core task set",
    (multi.report.runs ?? []).every((run) => run.totals.tasks === 9),
  );

  console.log("\nnegative control: sim-nomemory");
  const negative = runSuite("sim-nomemory");
  check("exit status 0", negative.status === 0, `got ${negative.status}`);
  check("overall <= 50", negative.report.overall <= 0.5, negative.report.overall.toFixed(4));
  check("memory <= 50", section(negative.report, "memory").score <= 0.5);
  check("MQAR task <= 10", taskScore(negative.report, "memory/mqar") <= 0.1);
  check("capacity task <= 10", taskScore(negative.report, "memory/capacity") <= 0.1);
  check("learning == 0", section(negative.report, "learning").score === 0);
  check("continuity == 0", section(negative.report, "continuity").score === 0);

  console.log("\nisolated learning: sim-noskill");
  const noSkill = runSuite("sim-noskill");
  check("exit status 0", noSkill.status === 0, `got ${noSkill.status}`);
  check("learning == 0", section(noSkill.report, "learning").score === 0);
  check("memory >= 90", section(noSkill.report, "memory").score >= 0.9);
  check("continuity >= 90", section(noSkill.report, "continuity").score >= 0.9);

  console.log("\nleak probe: sim-leaky");
  const leaky = runSuite("sim-leaky");
  check("exit status 1 (invalid run)", leaky.status === 1, `got ${leaky.status}`);
  const scoping = section(leaky.report, "scoping");
  check("scoping score == 0", scoping.score === 0);
  check("scoping has no valid tasks", scoping.validTasks === 0, `${scoping.validTasks} valid`);
  check(
    "scoping matrix catches the leak",
    leaky.report.results.some(
      (result) => result.taskId === "scoping/matrix" && result.status === "ok" && !result.validity,
    ),
  );
  check("leaks are attributed as validity failures", (leaky.report.totals?.failureKinds?.validity ?? 0) >= 1);

  console.log("\ndeterminism: sim-memory repeated");
  const repeated = runSuite("sim-memory");
  check(
    "identical task scores for the same seed",
    JSON.stringify(scores(repeated.report)) === JSON.stringify(scores(positive.report)),
  );

  if (failures.length > 0) {
    console.error(`\nSelfcheck failed (${failures.length}):`);
    for (const failure of failures) console.error(`  - ${failure}`);
    console.error(`\nScratch reports kept at ${out}`);
    process.exit(1);
  }

  rmSync(out, { recursive: true, force: true });
  console.log("\nSelfcheck passed.");
} catch (error) {
  console.error(`\nSelfcheck error: ${error instanceof Error ? error.message : String(error)}`);
  console.error(`Scratch reports kept at ${out}`);
  process.exit(1);
}
