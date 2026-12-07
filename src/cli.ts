#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { loadManifest, PRESETS } from "./presets.js";
import { formatMarkdown, redactReport } from "./report.js";
import { runSuite } from "./runner.js";
import { allTasks, filterTasks, listSections } from "./suites/index.js";
import { nowIso, writeFileEnsuring } from "./util.js";
import type { SuiteReport } from "./types.js";

const require = createRequire(import.meta.url);
const pkg = require("../package.json") as { version?: string };

type FlagValue = string | true;
type Flags = Map<string, FlagValue>;

const USAGE = `harnessbench — black-box evaluation for coding-agent harnesses

Usage:
  harnessbench list [--json]
  harnessbench run [options]
  harnessbench compare <report-a.json> <report-b.json>

Run options:
  --config <preset|file>   preset (${Object.keys(PRESETS).join(", ")}) or manifest JSON
                           default: sim-memory
  --suite <a,b>            only these sections
  --task <a,b>             only these task ids
  --reps <n>               repetitions per task
  --seed <value>           deterministic nonce seed
  --out <dir>              report directory (default: reports)
  --keep                   keep per-run scratch directories
  --verbose                live progress on stderr
  --json                   print the report as JSON

What is measured:
  memory       retention, correction, and honesty about unknown facts
  scoping      no leakage between projects
  learning     preference adoption and procedure transfer to held-out tasks
  efficiency   retrieval correctness within token and time budgets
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
      allTasks.map((task) => ({ id: task.id, section: task.section, description: task.description })),
      null,
      2,
    ));
    return;
  }
  console.log(`Sections: ${listSections().join(", ")}\n`);
  console.log(`${"SECTION".padEnd(12)} ${"TASK".padEnd(28)} DESCRIPTION`);
  for (const task of allTasks) {
    console.log(`${task.section.padEnd(12)} ${task.id.padEnd(28)} ${task.description}`);
  }
}

async function runCommand(flags: Flags): Promise<void> {
  const manifest = await loadManifest(text(flags, "config") ?? "sim-memory");
  const tasks = filterTasks(csv(text(flags, "suite")), csv(text(flags, "task")));
  if (tasks.length === 0) throw new Error("No tasks match the requested filters.");

  const repsRaw = text(flags, "reps");
  const reps = repsRaw === undefined ? undefined : Number(repsRaw);
  if (reps !== undefined && (!Number.isInteger(reps) || reps < 1)) {
    throw new Error("--reps must be a positive integer.");
  }

  const seed = text(flags, "seed") ?? Math.random().toString(36).slice(2, 10);
  const outDir = text(flags, "out") ?? "reports";
  const keep = flags.get("keep") === true;
  const verbose = flags.get("verbose") === true;

  const report = await runSuite({
    manifest,
    tasks,
    seed,
    reps,
    keep,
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
    console.log(`Overall ${pct(report.overall)} / 100\n`);
    for (const section of report.sections) {
      const stage = `${section.validTasks}/${section.tasks} valid`;
      console.log(`${section.section.padEnd(12)} ${pct(section.score).padStart(6)}   (${stage})`);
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

function sectionMap(report: SuiteReport): Map<string, number> {
  return new Map(report.sections.map((section) => [section.section, section.score]));
}

async function compareCommand(aFile: string, bFile: string): Promise<void> {
  const a = await readReport(aFile);
  const b = await readReport(bFile);
  const aSections = sectionMap(a);
  const bSections = sectionMap(b);
  const names = [...new Set([...aSections.keys(), ...bSections.keys()])];

  console.log(`A: ${a.harness.id.padEnd(24)} overall ${pct(a.overall)}  (${a.seed})`);
  console.log(`B: ${b.harness.id.padEnd(24)} overall ${pct(b.overall)}  (${b.seed})\n`);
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

  if (command === "compare") {
    const [aFile, bFile] = rest;
    if (!aFile || !bFile) throw new Error("compare requires two report files.");
    await compareCommand(aFile, bFile);
    return;
  }

  const flags = parseFlags(rest);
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
