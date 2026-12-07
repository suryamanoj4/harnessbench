import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { readFileOrNull, ensureDir, nowIso, parseUsage, pathExists, runProcess, writeFileEnsuring, mulberry32, hashSeed, makeNonce, truncate } from "./util.js";
import { scoreTask, summarizeSections, overallScore, toOutcome } from "./scoring.js";
import type {
  Check,
  CheckOutcome,
  CheckResult,
  EvalContext,
  HarnessManifest,
  SectionScore,
  Step,
  SuiteReport,
  Task,
  TaskContext,
  TaskRunResult,
  TokenUsage,
  TurnRecord,
} from "./types.js";

export interface RunOptions {
  manifest: HarnessManifest;
  tasks: readonly Task[];
  seed: string;
  reps?: number | undefined;
  keep?: boolean | undefined;
  log?: ((line: string) => void) | undefined;
}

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

  const args = [...rest];
  let stdin = "";
  if ((manifest.promptMode ?? "stdin") === "arg") {
    args.push(step.prompt);
  } else {
    stdin = step.prompt;
  }

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    ...(manifest.env ?? {}),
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
    prompt: step.prompt,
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
  let projectDir = workspace;
  let status: "ok" | "error" = "ok";
  let error: string | undefined;

  try {
    await task.setup(ctx);
    const steps = task.steps(ctx);
    log?.(`  steps: ${steps.length}`);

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
    if (keep) {
      log?.(`  kept: ${runRoot}`);
    } else {
      await rm(runRoot, { recursive: true, force: true });
    }
  }

  const taskScore = scoreTask(outcomes);
  const usage = turns.reduce((total, turn) => addUsage(total, turn.usage), EMPTY_USAGE);

  return {
    taskId: task.id,
    section: task.section,
    description: task.description,
    harnessId: manifest.id,
    rep,
    status,
    error,
    checks: outcomes,
    score: status === "error" ? 0 : taskScore.score,
    validity: status === "error" ? false : taskScore.validity,
    usage,
    turns: turns.length,
    durationMs: Date.now() - started,
    transcript: turns,
    startedAt,
    finishedAt: nowIso(),
  };
}

export async function runSuite(options: RunOptions): Promise<SuiteReport> {
  const startedAt = nowIso();
  const results: TaskRunResult[] = [];

  for (const task of options.tasks) {
    const reps = options.reps ?? task.reps ?? 1;
    for (let rep = 1; rep <= reps; rep += 1) {
      options.log?.(`→ ${task.id} (rep ${rep}/${reps})`);
      const result = await executeTask(options.manifest, task, rep, options.seed, options.keep ?? false, options.log);
      results.push(result);
      const flags = result.validity ? "" : " [invalid]";
      options.log?.(`  score ${(result.score * 100).toFixed(1)}${flags}${result.error ? ` — ${result.error}` : ""}`);
    }
  }

  const sections: SectionScore[] = summarizeSections(results);
  return {
    harness: options.manifest,
    seed: options.seed,
    startedAt,
    finishedAt: nowIso(),
    results,
    sections,
    overall: overallScore(sections),
  };
}
