#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { discoverConfigFile, resolveHarness } from "./config.js";
import { diagnose, formatDoctor } from "./doctor.js";
import { ADAPTERS, detectAdapters, findExecutable } from "./harnesses.js";
import { initHarness } from "./init.js";
import { PRESETS } from "./presets.js";
import { formatMarkdown, redactReport } from "./report.js";
import { runSuite } from "./runner.js";
import { allTasks, filterTasks, listSections } from "./suites/index.js";
import { nowIso, writeFileEnsuring } from "./util.js";
import type { SuiteReport, TaskProfile, TaskRunResult } from "./types.js";

const require = createRequire(import.meta.url);
const pkg = require("../package.json") as { version?: string };

type FlagValue = string | true;
type Flags = Map<string, FlagValue>;

const USAGE = `harnessbench — black-box evaluation for coding-agent harnesses

Usage:
  harnessbench detect [--json]
  harnessbench init [options]
  harnessbench doctor [options]
  harnessbench list [--json]
  harnessbench run [options]
  harnessbench compare <report-a.json> <report-b.json>
  harnessbench rank <report.json...> [--by score|tokens]

Getting started:
  harnessbench init                  choose an installed harness and write harnessbench.json
  harnessbench doctor                check the command and run one probe prompt
  harnessbench run --reps 3          run the core suite (9 tasks)
  harnessbench run --profile full    run all 24 tasks

Init options:
  --harness <id>           built-in harness (${ADAPTERS.map((adapter) => adapter.id).join(", ")})
  --command <line>         custom harness command, e.g. "my-agent run"
  --prompt-mode <mode>     stdin or arg (default: arg for custom commands)
  --timeout <ms>           per-prompt timeout (default: 600000)
  --name <id>              report identifier
  --out <file>             config path (default: harnessbench.json)
  --force                  overwrite an existing config
  --print                  print the manifest instead of writing it
  --yes                    pick the first detected harness in a script

Run options:
  --config <preset|file>   preset (${Object.keys(PRESETS).join(", ")}) or manifest JSON
                           (default: discovered config, then the only detected harness)
  --harness <id>           use a built-in harness without a config file
  --profile <core|full>    task set (default: core; explicit --suite/--task defaults to full)
  --all                    shorthand for --profile full
  --suite <a,b>            only these sections
  --task <a,b>             only these task ids
  --reps <n>               repetitions per task with the same seed
  --seed <value>           deterministic base nonce seed
  --seeds <n>              independent seeds per task (default: 1)
  --out <dir>              report directory (default: reports)
  --keep                   keep per-run scratch directories (also skips cleanup)
  --no-cleanup             keep harness sessions created by this run
  --verbose                live progress on stderr
  --json                   print the report as JSON

Doctor options:
  --config <preset|file>   diagnose this manifest
  --harness <id>           diagnose a built-in harness
  --json                   print the doctor result as JSON

What is measured:
  memory       retention, composite recall, correction, retraction, honesty
  scoping      no leakage between projects
  learning     preference adoption, corrected preferences, procedure transfer
  continuity   plans taught in one session are executed in a later session
  efficiency   retrieval correctness; tokens and time are reported as cost, not a 0-100 score
  robustness   taught facts beat stale workspace notes

Every run uses unguessable nonce facts, so a task cannot pass by reading the
fixture or guessing. Validity checks (leakage, fabrication, empty answers,
crashes) zero a task and are reported separately.
`;

function parseFlags(args: readonly string[]): Flags {
  const flags: Flags = new Map();
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (!arg) continue;
    if (!arg.startsWith("--")) throw new Error(`Unexpected argument "${arg}".`);
    const body = arg.slice(2);
    const equals = body.indexOf("=");
    if (equals >= 0) {
      flags.set(body.slice(0, equals), body.slice(equals + 1));
      continue;
    }
    const next = args[index + 1];
    if (next !== undefined && !next.startsWith("--")) {
      flags.set(body, next);
      index += 1;
    } else {
      flags.set(body, true);
    }
  }
  return flags;
}

function text(flags: Flags, key: string): string | undefined {
  const value = flags.get(key);
  return typeof value === "string" ? value : undefined;
}

function csv(value: string | undefined): string[] {
  if (!value) return [];
  return value.split(",").map((part) => part.trim()).filter(Boolean);
}

function pct(value: number): string {
  return `${(value * 100).toFixed(1)}`;
}

function listCommand(flags: Flags): void {
  if (flags.get("json") === true) {
    console.log(JSON.stringify(
      allTasks.map((task) => ({
        id: task.id,
        section: task.section,
        profile: task.profile ?? "full",
        description: task.description,
      })),
      null,
      2,
    ));
    return;
  }
  console.log(`Sections: ${listSections().join(", ")}\n`);
  console.log(`${"PROFILE".padEnd(7)} ${"SECTION".padEnd(12)} ${"TASK".padEnd(28)} DESCRIPTION`);
  for (const task of allTasks) {
    console.log(
      `${(task.profile ?? "full").padEnd(7)} ${task.section.padEnd(12)} ${task.id.padEnd(28)} ${task.description}`,
    );
  }
}

function detectCommand(flags: Flags): void {
  const installed = new Map(detectAdapters().map((entry) => [entry.adapter.id, entry.executable]));
  const configFile = discoverConfigFile();
  const adapters = ADAPTERS.map((adapter) => ({
    id: adapter.id,
    description: adapter.description,
    homepage: adapter.homepage,
    installed: installed.has(adapter.id),
    executable: installed.get(adapter.id) ?? null,
  }));

  if (flags.get("json") === true) {
    console.log(JSON.stringify({ configFile, adapters }, null, 2));
    return;
  }

  console.log(`Config: ${configFile ?? "(none found)"}\n`);
  console.log(`${"HARNESS".padEnd(14)} ${"STATUS".padEnd(10)} EXECUTABLE`);
  for (const adapter of adapters) {
    console.log(
      `${adapter.id.padEnd(14)} ${(adapter.installed ? "installed" : "-").padEnd(10)} ${adapter.executable ?? ""}`,
    );
  }
  if (adapters.every((adapter) => !adapter.installed)) {
    console.log("\nNo supported harness found. Use `harnessbench init --command \"<command>\"`.");
  } else if (!configFile) {
    console.log("\nRun `harnessbench init` to save a config, or `harnessbench run --harness <id>`.");
  }
}

async function initCommand(flags: Flags): Promise<void> {
  await initHarness({
    harness: text(flags, "harness"),
    command: text(flags, "command"),
    promptMode: text(flags, "prompt-mode"),
    timeoutMs: text(flags, "timeout"),
    name: text(flags, "name"),
    out: text(flags, "out"),
    force: flags.get("force") === true,
    print: flags.get("print") === true,
    yes: flags.get("yes") === true,
  });
}

async function doctorCommand(flags: Flags): Promise<void> {
  const resolved = await resolveHarness({
    config: text(flags, "config"),
    harness: text(flags, "harness"),
  });
  const report = await diagnose(resolved.manifest, resolved.source);
  if (flags.get("json") === true) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(formatDoctor(report));
  }
  process.exitCode = report.ok ? 0 : 1;
}

async function runCommand(flags: Flags): Promise<void> {
  const resolved = await resolveHarness({
    config: text(flags, "config"),
    harness: text(flags, "harness"),
  });
  const manifest = resolved.manifest;
  const binary = manifest.command[0];
  if (binary && !binary.includes("/") && !binary.includes("\\") && !findExecutable(binary)) {
    throw new Error(
      `Command not found: ${binary}. Install it, fix PATH, or run \`harnessbench doctor\` and \`harnessbench init\`.`,
    );
  }
  const sections = csv(text(flags, "suite"));
  const ids = csv(text(flags, "task"));
  const profileValue = text(flags, "profile");
  if (profileValue !== undefined && profileValue !== "core" && profileValue !== "full") {
    throw new Error("--profile must be \"core\" or \"full\".");
  }
  const profile: TaskProfile = flags.get("all") === true
    ? "full"
    : (profileValue as TaskProfile | undefined)
      ?? (sections.length > 0 || ids.length > 0 ? "full" : "core");
  const tasks = filterTasks(sections, ids, profile);
  if (tasks.length === 0) throw new Error("No tasks match the requested filters.");

  const repsRaw = text(flags, "reps");
  const reps = repsRaw === undefined ? undefined : Number(repsRaw);
  if (reps !== undefined && (!Number.isInteger(reps) || reps < 1)) {
    throw new Error("--reps must be a positive integer.");
  }

  const seedsRaw = text(flags, "seeds");
  const seedCount = seedsRaw === undefined ? 1 : Number(seedsRaw);
  if (!Number.isInteger(seedCount) || seedCount < 1 || seedCount > 20) {
    throw new Error("--seeds must be an integer between 1 and 20.");
  }
  const seed = text(flags, "seed") ?? Math.random().toString(36).slice(2, 10);
  const seeds = Array.from(
    { length: seedCount },
    (_, index) => index === 0 ? seed : `${seed}-s${index + 1}`,
  );
  const outDir = text(flags, "out") ?? "reports";
  const keep = flags.get("keep") === true;
  const cleanup = flags.get("no-cleanup") === true ? false : !keep;
  const verbose = flags.get("verbose") === true;

  const report = await runSuite({
    manifest,
    tasks,
    seed,
    seeds,
    profile,
    reps,
    keep,
    cleanup,
    log: verbose ? (line) => console.error(line) : undefined,
  });

  const stamp = nowIso().replaceAll(/[:.]/g, "-");
  const base = path.join(outDir, `${stamp}-${manifest.id}`);
  const redacted = redactReport(report);
  await writeFileEnsuring(`${base}.json`, `${JSON.stringify(redacted, null, 2)}\n`);
  await writeFileEnsuring(`${base}.md`, formatMarkdown(report));

  if (flags.get("json") === true) {
    console.log(JSON.stringify(redacted, null, 2));
  } else {
    console.log(`HarnessBench · ${manifest.id} · seed ${seed}`);
    if (seeds.length > 1) console.log(`Seeds: ${seeds.join(", ")}`);
    console.log(`Source: ${resolved.source}`);
    console.log(`Profile: ${report.profile} · ${report.totals.tasks} task runs · ${report.totals.turns} turns · ${seeds.length} seed${seeds.length === 1 ? "" : "s"}`);
    console.log(`Overall ${pct(report.overall)} / 100\n`);
    for (const section of report.sections) {
      const stage = `${section.validTasks}/${section.tasks} valid`;
      console.log(`${section.section.padEnd(12)} ${pct(section.score).padStart(6)}   (${stage})`);
    }
    const tokens = report.totals.estimated ? `~${report.totals.tokens.toLocaleString()}` : report.totals.tokens.toLocaleString();
    console.log(`\nTokens: ${tokens} · Time: ${(report.totals.durationMs / 60_000).toFixed(1)} min`);
    if ((report.totals.cleanupFailures ?? 0) > 0) {
      console.log(`Cleanup warnings: ${report.totals.cleanupFailures} project director${report.totals.cleanupFailures === 1 ? "y" : "ies"} failed`);
    }
    console.log(`\nJSON:   ${base}.json`);
    console.log(`Report: ${base}.md`);
  }

  const problematic = report.results.some((result) => result.status === "error" || !result.validity);
  process.exitCode = problematic ? 1 : 0;
}

async function readReport(file: string): Promise<SuiteReport> {
  const raw = await readFile(path.resolve(file), "utf8");
  const parsed = JSON.parse(raw) as SuiteReport;
  if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.sections) || !Array.isArray(parsed.results)) {
    throw new Error(`${file} is not a HarnessBench report.`);
  }
  return parsed;
}

interface Cost {
  tokens: number;
  durationMs: number;
  estimated: boolean;
  turns: number;
}

function reportCost(report: SuiteReport): Cost {
  if (report.totals) {
    return {
      tokens: report.totals.tokens,
      durationMs: report.totals.durationMs,
      estimated: report.totals.estimated,
      turns: report.totals.turns,
    };
  }
  return {
    tokens: report.results.reduce((total, result) => total + result.usage.total, 0),
    durationMs: report.results.reduce((total, result) => total + result.durationMs, 0),
    estimated: report.results.some((result) => result.usage.estimated),
    turns: report.results.reduce((total, result) => total + result.turns, 0),
  };
}

function sectionCost(report: SuiteReport, name: string): Cost {
  const rows = report.results.filter((result) => result.section === name);
  return {
    tokens: rows.reduce((total, result) => total + result.usage.total, 0),
    durationMs: rows.reduce((total, result) => total + result.durationMs, 0),
    estimated: rows.some((result) => result.usage.estimated),
    turns: rows.reduce((total, result) => total + result.turns, 0),
  };
}

function seedText(report: SuiteReport): string {
  return (report.seeds && report.seeds.length > 0 ? report.seeds : [report.seed]).join(", ");
}

function resultMap(report: SuiteReport, includeSeed: boolean): Map<string, TaskRunResult> {
  return new Map(report.results.map((result) => [
    `${result.taskId}#${result.rep}${includeSeed ? `@${result.seed ?? report.seed}` : ""}`,
    result,
  ]));
}

function tokenText(cost: Cost): string {
  return `${cost.estimated ? "~" : ""}${cost.tokens.toLocaleString()}`;
}

function ratioText(left: number, right: number): string {
  if (left <= 0) return "n/a";
  return `x${(right / left).toFixed(2)}`;
}

function failureSummary(report: SuiteReport): string {
  const counts = report.totals?.failureKinds ?? report.results.reduce<Record<string, number>>((total, result) => {
    total[result.failureKind ?? "none"] = (total[result.failureKind ?? "none"] ?? 0) + 1;
    return total;
  }, {});
  return Object.entries(counts)
    .filter(([cause, count]) => cause !== "none" && count > 0)
    .map(([cause, count]) => `${cause}=${count}`)
    .join(", ") || "none";
}

async function compareCommand(aFile: string, bFile: string): Promise<void> {
  const a = await readReport(aFile);
  const b = await readReport(bFile);
  const aSections = new Map(a.sections.map((section) => [section.section, section.score]));
  const bSections = new Map(b.sections.map((section) => [section.section, section.score]));
  const names = [...new Set([...aSections.keys(), ...bSections.keys()])];
  const aCost = reportCost(a);
  const bCost = reportCost(b);

  console.log(`A: ${a.harness.id.padEnd(24)} score ${pct(a.overall).padStart(5)}  ${tokenText(aCost).padStart(8)} tokens  ${(aCost.durationMs / 60_000).toFixed(1).padStart(5)} min  causes: ${failureSummary(a)}  (${seedText(a)})`);
  console.log(`B: ${b.harness.id.padEnd(24)} score ${pct(b.overall).padStart(5)}  ${tokenText(bCost).padStart(8)} tokens  ${(bCost.durationMs / 60_000).toFixed(1).padStart(5)} min  causes: ${failureSummary(b)}  (${seedText(b)})`);
  const aSeeds = [...(a.seeds ?? [a.seed])].sort().join(",");
  const bSeeds = [...(b.seeds ?? [b.seed])].sort().join(",");
  if (aSeeds !== bSeeds) console.log(`Warning: reports use different seed sets (A: ${seedText(a)}; B: ${seedText(b)}).`);
  if ((a.profile ?? "full") !== (b.profile ?? "full")) {
    console.log(`Warning: reports use different profiles (A: ${a.profile ?? "full"}; B: ${b.profile ?? "full"}).`);
  }
  console.log("");

  console.log(`${"SECTION".padEnd(12)} ${"A".padStart(7)} ${"B".padStart(7)} ${"DELTA".padStart(8)}`);
  for (const name of names) {
    const left = aSections.get(name) ?? 0;
    const right = bSections.get(name) ?? 0;
    const delta = (right - left) * 100;
    const sign = delta > 0 ? "+" : "";
    console.log(`${name.padEnd(12)} ${pct(left).padStart(7)} ${pct(right).padStart(7)} ${`${sign}${delta.toFixed(1)}`.padStart(8)}`);
  }
  const overallDelta = (b.overall - a.overall) * 100;
  const sign = overallDelta > 0 ? "+" : "";
  console.log(`${"OVERALL".padEnd(12)} ${pct(a.overall).padStart(7)} ${pct(b.overall).padStart(7)} ${`${sign}${overallDelta.toFixed(1)}`.padStart(8)}`);
  console.log("");

  console.log("Cost by section (tokens; ratio B/A, lower is better)");
  console.log(`${"SECTION".padEnd(12)} ${"A".padStart(8)} ${"B".padStart(8)} ${"RATIO".padStart(7)}`);
  for (const name of names) {
    const left = sectionCost(a, name);
    const right = sectionCost(b, name);
    console.log(
      `${name.padEnd(12)} ${tokenText(left).padStart(8)} ${tokenText(right).padStart(8)} ${ratioText(left.tokens, right.tokens).padStart(7)}`,
    );
  }
  console.log(
    `${"OVERALL".padEnd(12)} ${tokenText(aCost).padStart(8)} ${tokenText(bCost).padStart(8)} ${ratioText(aCost.tokens, bCost.tokens).padStart(7)}`,
  );
  console.log("");

  const includeSeed = aSeeds !== bSeeds || (a.seeds?.length ?? 0) > 1 || (b.seeds?.length ?? 0) > 1;
  const aTasks = resultMap(a, includeSeed);
  const bTasks = resultMap(b, includeSeed);
  const allKeys = [...new Set([...aTasks.keys(), ...bTasks.keys()])];
  const keys = aSeeds === bSeeds
    ? allKeys
    : allKeys.filter((key) => aTasks.has(key) && bTasks.has(key));
  if (aSeeds !== bSeeds) {
    console.log("Per-task comparison limited to shared seed/task keys.\n");
  }
  console.log("Per-task cost (tokens; ratio B/A, lower is better)");
  console.log(`${"TASK".padEnd(30)} ${"A".padStart(8)} ${"B".padStart(8)} ${"RATIO".padStart(7)} ${"ΔSCORE".padStart(8)}`);
  for (const key of keys) {
    const left = aTasks.get(key);
    const right = bTasks.get(key);
    const leftTokens = left?.usage.total ?? 0;
    const rightTokens = right?.usage.total ?? 0;
    const scoreDelta = (right?.score ?? 0) - (left?.score ?? 0);
    const scoreSign = scoreDelta > 0 ? "+" : "";
    console.log(
      `${key.padEnd(30)} ${tokenText({ ...aCost, tokens: leftTokens }).padStart(8)} ${tokenText({ ...bCost, tokens: rightTokens }).padStart(8)} ${ratioText(leftTokens, rightTokens).padStart(7)} ${`${scoreSign}${(scoreDelta * 100).toFixed(1)}`.padStart(8)}`,
    );
  }
}

async function rankCommand(files: readonly string[], by: "score" | "tokens"): Promise<void> {
  if (files.length < 2) throw new Error("rank requires at least two report files.");
  const reports = await Promise.all(files.map(readReport));
  const rows = reports.map((report) => ({
    report,
    cost: reportCost(report),
  }));
  rows.sort((left, right) => by === "tokens"
    ? left.cost.tokens - right.cost.tokens
    : right.report.overall - left.report.overall
      || left.cost.tokens - right.cost.tokens);

  const seedKeys = reports.map((report) => (report.seeds ?? [report.seed]).slice().sort().join(","));
  const seedLabels = reports.map((report) => `${report.harness.id}=${(report.seeds ?? [report.seed]).join("+")}`);
  const profiles = new Set(reports.map((report) => report.profile ?? "full"));
  if (new Set(seedKeys).size > 1) console.log(`Warning: reports use different seed sets (${seedLabels.join("; ")}).`);
  if (profiles.size > 1) console.log(`Warning: reports use different profiles (${[...profiles].join(", ")}).`);
  if (new Set(seedKeys).size > 1 || profiles.size > 1) console.log("");

  const minTokens = Math.min(...rows.map((row) => row.cost.tokens));
  console.log(`Ranked by ${by === "tokens" ? "tokens (lower is better)" : "score (higher is better)"}\n`);
  console.log(`${"#".padStart(2)} ${"HARNESS".padEnd(28)} ${"PROFILE".padEnd(6)} ${"SCORE".padStart(7)} ${"VALID".padStart(7)} ${"TOKENS".padStart(10)} ${"COST".padStart(7)} ${"TIME".padStart(7)}`);
  rows.forEach((row, index) => {
    const valid = `${row.report.totals?.validTasks ?? row.report.results.filter((result) => result.validity).length}/${row.report.totals?.tasks ?? row.report.results.length}`;
    const tokens = row.cost.estimated ? `~${row.cost.tokens.toLocaleString()}` : row.cost.tokens.toLocaleString();
    const costRatio = minTokens > 0 ? `x${(row.cost.tokens / minTokens).toFixed(2)}` : "n/a";
    console.log(
      `${String(index + 1).padStart(2)} ${row.report.harness.id.padEnd(28)} ${(row.report.profile ?? "full").padEnd(6)} ${pct(row.report.overall).padStart(7)} ${valid.padStart(7)} ${tokens.padStart(10)} ${costRatio.padStart(7)} ${`${(row.cost.durationMs / 60_000).toFixed(1)}m`.padStart(7)}`,
    );
  });
}

async function main(): Promise<void> {
  const [command, ...rest] = process.argv.slice(2);

  if (!command || command === "--help" || command === "-h") {
    console.log(USAGE);
    return;
  }
  if (command === "--version" || command === "-v") {
    console.log(pkg.version ?? "0.0.0");
    return;
  }
  if (rest.includes("--help") || rest.includes("-h")) {
    console.log(USAGE);
    return;
  }

  if (command === "compare") {
    const [aFile, bFile] = rest;
    if (!aFile || !bFile) throw new Error("compare requires two report files.");
    await compareCommand(aFile, bFile);
    return;
  }

  if (command === "rank") {
    const files: string[] = [];
    let by = "score";
    for (let index = 0; index < rest.length; index += 1) {
      const arg = rest[index];
      if (!arg) continue;
      if (arg === "--by") {
        const value = rest[index + 1];
        if (!value) throw new Error("--by requires a value.");
        by = value;
        index += 1;
      } else if (arg.startsWith("--by=")) {
        by = arg.slice("--by=".length);
      } else if (arg.startsWith("--")) {
        throw new Error(`Unknown rank option "${arg}".`);
      } else {
        files.push(arg);
      }
    }
    if (files.length < 2) throw new Error("rank requires at least two report files.");
    if (by !== "score" && by !== "tokens") throw new Error("--by must be \"score\" or \"tokens\".");
    await rankCommand(files, by);
    return;
  }

  const flags = parseFlags(rest);
  if (command === "detect") {
    detectCommand(flags);
    return;
  }
  if (command === "init") {
    await initCommand(flags);
    return;
  }
  if (command === "doctor") {
    await doctorCommand(flags);
    return;
  }
  if (command === "list") {
    listCommand(flags);
    return;
  }
  if (command === "run") {
    await runCommand(flags);
    return;
  }

  throw new Error(`Unknown command "${command}". See --help.`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
