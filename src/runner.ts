import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { readFileOrNull, ensureDir, nowIso, parseUsage, pathExists, runProcess, writeFileEnsuring, mulberry32, hashSeed, makeNonce, truncate } from "./util.js";
import { runCleanup } from "./cleanup.js";
import { failureKind, overallScore, scoreTask, summarizeSections, toOutcome, usageTotals } from "./scoring.js";
import type {
  Check,
  CheckOutcome,
  CheckResult,
  CleanupSummary,
  EvalContext,
  HarnessManifest,
  ReportTotals,
  SeedScore,
  SectionScore,
  Step,
  SuiteReport,
  Task,
  TaskContext,
  TaskProfile,
  TaskRunResult,
  TokenUsage,
  TurnRecord,
} from "./types.js";

export interface RunOptions {
  manifest: HarnessManifest;
  tasks: readonly Task[];
  /** Base seed. Its value is also the first seed when `seeds` is omitted. */
  seed: string;
  /** Additional independent seeds. Each seed runs the full selected task list. */
  seeds?: readonly string[] | undefined;
  profile?: TaskProfile | undefined;
  reps?: number | undefined;
  keep?: boolean | undefined;
  /** Defaults to true unless keep is set. */
  cleanup?: boolean | undefined;
  log?: ((line: string) => void) | undefined;
}

const AUTOMATION_PREAMBLE =
  "Automated evaluation run. Work autonomously and do not wait for user confirmation. " +
  "If a memory, skill, or tool system presents a pending proposal or approval step that matches the task, accept it.";

function createTaskContext(runRoot: string, taskId: string, rep: number, seed: string): TaskContext {
  const workspace = path.join(runRoot, "workspace");
  const stateDir = path.join(runRoot, "state");
  const rng = mulberry32(hashSeed(`${seed}:${taskId}:${rep}`));
  const facts = new Map<string, string>();

  return {
    runRoot,
    workspace,
    stateDir,
    taskId,
    rep,
    fact(name: string): string {
      const existing = facts.get(name);
      if (existing !== undefined) return existing;
      const value = makeNonce(rng);
      facts.set(name, value);
      return value;
    },
    async write(relativePath: string, content: string): Promise<void> {
      await writeFileEnsuring(path.resolve(workspace, relativePath), content);
    },
    async writeRoot(relativePath: string, content: string): Promise<void> {
      await writeFileEnsuring(path.resolve(runRoot, relativePath), content);
    },
    async mkdir(relativePath: string): Promise<string> {
      const target = path.resolve(workspace, relativePath);
      await ensureDir(target);
      return target;
    },
    async read(relativePath: string): Promise<string | null> {
      return readFileOrNull(path.resolve(workspace, relativePath));
    },
    rng(): number {
      return rng();
    },
  };
}

const EMPTY_USAGE: TokenUsage = { input: 0, output: 0, cacheRead: 0, total: 0, estimated: false };

function addUsage(total: TokenUsage, turn: TokenUsage): TokenUsage {
  return {
    input: total.input + turn.input,
    output: total.output + turn.output,
    cacheRead: total.cacheRead + turn.cacheRead,
    total: total.total + turn.total,
    estimated: total.estimated || turn.estimated,
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function buildTotals(results: readonly TaskRunResult[]): ReportTotals {
  const failureKinds: Record<TaskRunResult["failureKind"], number> = {
    none: 0,
    "run-error": 0,
    validity: 0,
    gate: 0,
    partial: 0,
  };
  for (const result of results) failureKinds[result.failureKind] += 1;
  return {
    ...usageTotals(results),
    tasks: results.length,
    validTasks: results.filter((result) => result.validity).length,
    errors: results.filter((result) => result.status === "error").length,
    turns: results.reduce((total, result) => total + result.turns, 0),
    failureKinds,
    cleanupFailures: results.reduce((total, result) => total + (result.cleanup?.failures ?? 0), 0),
  };
}

function expandEnv(
  env: Record<string, string> | undefined,
  ctx: TaskContext,
): Record<string, string> {
  if (!env) return {};
  const values: Record<string, string> = {
    runRoot: ctx.runRoot,
    workspace: ctx.workspace,
    stateDir: ctx.stateDir,
    taskId: ctx.taskId,
    rep: String(ctx.rep),
  };
  return Object.fromEntries(
    Object.entries(env).map(([key, value]) => [
      key,
      value.replaceAll(/\{(runRoot|workspace|stateDir|taskId|rep)\}/g, (_, name: string) => values[name] ?? ""),
    ]),
  );
}

function expandCleanupEnv(
  manifest: HarnessManifest,
  ctx: TaskContext,
  projectDir: string,
): NodeJS.ProcessEnv {
  return {
    ...process.env,
    ...expandEnv(manifest.env, ctx),
    HB_WORKSPACE: ctx.workspace,
    HB_PROJECT: projectDir,
    HB_STATE_DIR: ctx.stateDir,
    HB_RUN_ROOT: ctx.runRoot,
    HB_TASK_ID: ctx.taskId,
    HB_REP: String(ctx.rep),
    HB_CLEANUP: "1",
  };
}

/**
 * Give each task a real git repository. Several tools (including repository
 * indexers and memory backends) behave differently outside one, and treating
 * that as a harness failure would make the score unfair.
 */
async function initializeWorkspaceGit(
  workspace: string,
  log: ((line: string) => void) | undefined,
): Promise<void> {
  if (process.env.HB_SKIP_GIT === "1") return;
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
  };
  const git = (args: string[]) => runProcess("git", args, {
    cwd: workspace,
    env,
    timeoutMs: 15_000,
  });

  const init = await git(["init", "-q", "-b", "main"]);
  if (init.exitCode !== 0) {
    log?.(`  git init skipped: ${truncate(init.stderr.trim() || "git unavailable", 160)}`);
    return;
  }
  const add = await git(["add", "-A"]);
  if (add.exitCode !== 0) {
    log?.(`  git add skipped: ${truncate(add.stderr.trim(), 160)}`);
    return;
  }
  const staged = await git(["diff", "--cached", "--quiet"]);
  if (staged.exitCode === 0) return;
  if (staged.exitCode !== 1) {
    log?.(`  git status skipped: ${truncate(staged.stderr.trim(), 160)}`);
    return;
  }
  const commit = await git([
    "-c", "user.name=HarnessBench",
    "-c", "user.email=bench@example.invalid",
    "-c", "commit.gpgsign=false",
    "commit", "-q", "-m", "seed",
  ]);
  if (commit.exitCode !== 0) {
    log?.(`  git seed commit skipped: ${truncate(commit.stderr.trim(), 160)}`);
  }
}

async function evaluate(
  checks: readonly Check[],
  ctx: TaskContext,
  projectDir: string,
  turns: readonly TurnRecord[],
): Promise<CheckOutcome[]> {
  const evalContext: EvalContext = {
    ctx,
    projectDir,
    turns,
    lastTurn: turns[turns.length - 1],
    read: (relativePath) => readFileOrNull(path.resolve(projectDir, relativePath)),
    exists: (relativePath) => pathExists(path.resolve(projectDir, relativePath)),
  };

  const outcomes: CheckOutcome[] = [];
  for (const check of checks) {
    let result: CheckResult;
    try {
      result = await check.run(evalContext);
    } catch (error) {
      result = { pass: false, message: `check error: ${errorMessage(error)}` };
    }
    outcomes.push(toOutcome(check, result));
  }
  return outcomes;
}

async function invoke(
  manifest: HarnessManifest,
  task: Task,
  step: Extract<Step, { kind: "prompt" }>,
  stepIndex: number,
  projectDir: string,
  ctx: TaskContext,
  timeoutMs: number,
): Promise<TurnRecord> {
  const [command, ...rest] = manifest.command;
  if (!command) throw new Error("harness command is empty");

  const preamble = manifest.promptPreamble === undefined
    ? AUTOMATION_PREAMBLE
    : manifest.promptPreamble;
  const prompt = preamble.trim().length > 0
    ? `${preamble.trim()}\n\n${step.prompt}`
    : step.prompt;

  const args = [...rest];
  let stdin = "";
  if ((manifest.promptMode ?? "stdin") === "arg") {
    args.push(prompt);
  } else {
    stdin = prompt;
  }

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    ...expandEnv(manifest.env, ctx),
    HB_WORKSPACE: ctx.workspace,
    HB_PROJECT: projectDir,
    HB_STATE_DIR: ctx.stateDir,
    HB_RUN_ROOT: ctx.runRoot,
    HB_TASK_ID: task.id,
    HB_REP: String(ctx.rep),
    HB_STEP: String(stepIndex),
  };
  if (step.sim) {
    env.HB_SIM_ACTION = Buffer.from(JSON.stringify(step.sim), "utf8").toString("base64");
  }

  const process_ = await runProcess(command, args, {
    cwd: projectDir,
    env,
    stdin,
    timeoutMs,
  });

  const response = process_.stdout.trim().length > 0 ? process_.stdout.trim() : process_.stderr.trim();
  const usage = parseUsage(
    `${process_.stdout}\n${process_.stderr}`,
    manifest.usagePattern,
    stdin.length,
    response.length,
  );

  return {
    stepIndex,
    label: step.label,
    projectDir,
    prompt,
    response,
    stderr: truncate(process_.stderr, 4000),
    exitCode: process_.exitCode,
    timedOut: process_.timedOut,
    durationMs: process_.durationMs,
    usage,
  };
}

async function executeTask(
  manifest: HarnessManifest,
  task: Task,
  rep: number,
  seed: string,
  keep: boolean,
  cleanup: boolean,
  log: ((line: string) => void) | undefined,
): Promise<TaskRunResult> {
  const runRoot = await mkdtemp(path.join(tmpdir(), "harnessbench-"));
  const workspace = path.join(runRoot, "workspace");
  const ctx = createTaskContext(runRoot, task.id, rep, seed);
  await ensureDir(workspace);
  await ensureDir(ctx.stateDir);

  const startedAt = nowIso();
  const started = Date.now();
  const turns: TurnRecord[] = [];
  const outcomes: CheckOutcome[] = [];
  const projectDirs = new Set<string>([workspace]);
  let projectDir = workspace;
  let status: "ok" | "error" = "ok";
  let error: string | undefined;
  let cleanupSummary: CleanupSummary | undefined;

  try {
    await task.setup(ctx);
    const steps = task.steps(ctx);
    log?.(`  steps: ${steps.length}`);

    for (const step of steps) {
      if (step.kind === "switchProject") {
        projectDirs.add(path.resolve(runRoot, step.project));
      }
    }
    for (const directory of projectDirs) {
      await ensureDir(directory);
      await initializeWorkspaceGit(directory, log);
    }

    for (let index = 0; index < steps.length; index += 1) {
      const step = steps[index];
      if (!step) continue;
      if (step.kind === "switchProject") {
        projectDir = path.resolve(runRoot, step.project);
        await ensureDir(projectDir);
        continue;
      }
      if (step.kind === "check") {
        outcomes.push(...await evaluate(step.checks, ctx, projectDir, turns));
        continue;
      }

      const turn = await invoke(
        manifest,
        task,
        step,
        index,
        projectDir,
        ctx,
        manifest.timeoutMs ?? 300_000,
      );
      turns.push(turn);

      if (turn.timedOut) {
        status = "error";
        error = `step ${index} timed out`;
        break;
      }
      if (turn.exitCode !== 0) {
        status = "error";
        error = `step ${index} exited ${turn.exitCode}: ${truncate(turn.stderr, 500)}`;
        break;
      }

      if (step.checks) {
        outcomes.push(...await evaluate(step.checks, ctx, projectDir, turns));
      }
    }
  } catch (caught) {
    status = "error";
    error = errorMessage(caught);
  } finally {
    if (cleanup && manifest.cleanupCommand && manifest.cleanupCommand.length > 0) {
      const messages: string[] = [];
      let failures = 0;
      for (const directory of projectDirs) {
        const result = await runCleanup(manifest, {
          cwd: directory,
          env: expandCleanupEnv(manifest, ctx, directory),
        });
        if (result.attempted && (result.timedOut || result.exitCode !== 0)) {
          failures += 1;
          messages.push(
            `${path.basename(directory)}: ${result.timedOut ? "timed out" : `exit ${result.exitCode ?? "unknown"}`}` +
              `${result.output ? ` — ${truncate(result.output, 300)}` : ""}`,
          );
        }
      }
      cleanupSummary = { attempts: projectDirs.size, failures, messages };
      if (failures > 0) {
        log?.(`  cleanup warning: ${failures}/${projectDirs.size} failed`);
      }
    }
    if (keep) {
      log?.(`  kept: ${runRoot}`);
    } else {
      await rm(runRoot, { recursive: true, force: true });
    }
  }

  const taskScore = scoreTask(outcomes);
  const usage = turns.reduce((total, turn) => addUsage(total, turn.usage), EMPTY_USAGE);
  const score = status === "error" ? 0 : taskScore.score;
  const validity = status === "error" ? false : taskScore.validity;

  return {
    taskId: task.id,
    section: task.section,
    description: task.description,
    harnessId: manifest.id,
    seed,
    rep,
    status,
    error,
    checks: outcomes,
    score,
    validity,
    failureKind: failureKind({ status, validity, checks: outcomes, score }),
    usage,
    turns: turns.length,
    durationMs: Date.now() - started,
    transcript: turns,
    startedAt,
    finishedAt: nowIso(),
    cleanup: cleanupSummary,
  };
}

export async function runSuite(options: RunOptions): Promise<SuiteReport> {
  const startedAt = nowIso();
  const results: TaskRunResult[] = [];
  const seeds = options.seeds && options.seeds.length > 0
    ? [...new Set(options.seeds)]
    : [options.seed];
  const keep = options.keep ?? false;
  const cleanup = options.cleanup ?? !keep;

  for (const seed of seeds) {
    for (const task of options.tasks) {
      const reps = options.reps ?? task.reps ?? 1;
      for (let rep = 1; rep <= reps; rep += 1) {
        const seedLabel = seeds.length > 1 ? ` · seed ${seed}` : "";
        options.log?.(`→ ${task.id} (rep ${rep}/${reps}${seedLabel})`);
        const result = await executeTask(
          options.manifest,
          task,
          rep,
          seed,
          keep,
          cleanup,
          options.log,
        );
        results.push(result);
        const flags = result.validity ? "" : " [invalid]";
        options.log?.(`  score ${(result.score * 100).toFixed(1)}${flags}${result.error ? ` — ${result.error}` : ""}`);
      }
    }
  }

  const sections: SectionScore[] = summarizeSections(results);
  const runs: SeedScore[] = seeds.map((seed) => {
    const seedResults = results.filter((result) => result.seed === seed);
    const seedSections = summarizeSections(seedResults);
    return {
      seed,
      overall: overallScore(seedSections),
      sections: seedSections,
      totals: buildTotals(seedResults),
    };
  });
  return {
    harness: options.manifest,
    profile: options.profile ?? "full",
    seed: options.seed,
    seeds,
    runs,
    startedAt,
    finishedAt: nowIso(),
    results,
    sections,
    totals: buildTotals(results),
    overall: overallScore(sections),
  };
}
