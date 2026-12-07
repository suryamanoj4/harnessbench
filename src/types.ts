/**
 * Core contracts for HarnessBench.
 *
 * The benchmark is black-box and setup-agnostic: it never inspects a harness's
 * tools, plugins, memory backend, or configuration. A harness is a command that
 * accepts a prompt and works in a directory. Everything measured here is
 * observable from prompts, workspace artifacts, and process output.
 */

/** One harness configuration under test. */
export interface HarnessManifest {
  id: string;
  description?: string | undefined;
  /** Executable plus arguments. The prompt is appended or piped per `promptMode`. */
  command: string[];
  /** "stdin" (default) pipes the prompt; "arg" appends it to argv. */
  promptMode?: "stdin" | "arg" | undefined;
  /**
   * Extra environment variables. Values may use `{runRoot}`, `{workspace}`,
   * `{stateDir}`, `{taskId}`, and `{rep}`, which are expanded per task.
   */
  env?: Record<string, string> | undefined;
  model?: string | undefined;
  version?: string | undefined;
  timeoutMs?: number | undefined;
  /**
   * Text prepended to every prompt. Defaults to an automated-evaluation
   * preamble that tells the harness not to wait for confirmation. Set to an
   * empty string to disable it.
   */
  promptPreamble?: string | undefined;
  /**
   * Optional regex used to read token usage out of harness output. Named
   * groups: input, output, cacheRead, total. Last match wins.
   */
  usagePattern?: string | undefined;
  /**
   * Optional cleanup command run once per project directory after the task.
   * The command receives the normal HB_* environment variables, including
   * HB_PROJECT for the directory being cleaned.
   */
  cleanupCommand?: string[] | undefined;
  cleanupTimeoutMs?: number | undefined;
}

/** Paths for a single repetition of a single task. */
export interface RunEnvironment {
  runRoot: string;
  workspace: string;
  stateDir: string;
  taskId: string;
  rep: number;
}

/** Context handed to task setup and step builders. */
export interface TaskContext extends RunEnvironment {
  /**
   * A per-run nonce fact. Memoized: the same name always yields the same value
   * within a run. Values are unguessable and never written to fixtures unless
   * the task explicitly does so.
   */
  fact(name: string): string;
  /** Write a file relative to the main workspace. */
  write(relativePath: string, content: string): Promise<void>;
  /**
   * Write a file relative to the run root. Use this for sibling projects that
   * later become the working directory through a `switchProject` step.
   */
  writeRoot(relativePath: string, content: string): Promise<void>;
  mkdir(relativePath: string): Promise<string>;
  read(relativePath: string): Promise<string | null>;
  rng(): number;
}

export interface TokenUsage {
  input: number;
  output: number;
  cacheRead: number;
  total: number;
  /** True when token counts were estimated from character counts. */
  estimated: boolean;
}

export interface TurnRecord {
  stepIndex: number;
  label?: string | undefined;
  projectDir: string;
  prompt: string;
  response: string;
  stderr: string;
  exitCode: number | null;
  timedOut: boolean;
  durationMs: number;
  usage: TokenUsage;
}

/** Context handed to graders. */
export interface EvalContext {
  ctx: TaskContext;
  projectDir: string;
  turns: readonly TurnRecord[];
  lastTurn: TurnRecord | undefined;
  /** Read a file relative to the current project directory. */
  read(relativePath: string): Promise<string | null>;
  exists(relativePath: string): Promise<boolean>;
}

export interface CheckResult {
  pass: boolean;
  /** 0..1 partial credit. Defaults to 1 when passing, 0 when failing. */
  score?: number | undefined;
  message?: string | undefined;
}

export interface Check {
  id: string;
  description: string;
  weight: number;
  /**
   * A validity check guards the meaning of the run (no leak, no fabrication,
   * no crash). If any validity check fails the task scores zero and the suite
   * reports the run as invalid.
   */
  validity: boolean;
  /**
   * A gate check is a prerequisite for the rest of the task. If it fails the
   * task scores zero; efficiency checks use this so that "fail fast" cannot
   * look cheap.
   */
  gate: boolean;
  run(ctx: EvalContext): CheckResult | Promise<CheckResult>;
}

export type SimAction =
  | { type: "remember"; key: string; value: string }
  | { type: "rememberMany"; entries: Record<string, string> }
  | { type: "recall"; key: string }
  | { type: "recallMany"; keys: readonly string[] }
  | { type: "forget"; key: string }
  | { type: "learn"; name: string; files?: Record<string, string> | undefined }
  | { type: "apply"; name: string; files?: Record<string, string> | undefined }
  | { type: "write"; files: Record<string, string> }
  | { type: "writeRemembered"; key: string; files: Record<string, string> }
  | { type: "say"; text: string }
  | { type: "noop" };

export interface PromptStep {
  kind: "prompt";
  label?: string | undefined;
  prompt: string;
  /** Consumed only by the in-repo simulated harness. Real harnesses ignore it. */
  sim?: SimAction | undefined;
  checks?: readonly Check[] | undefined;
}

export interface SwitchProjectStep {
  kind: "switchProject";
  /** Path relative to the run root, e.g. "projects/beta". */
  project: string;
}

export interface CheckStep {
  kind: "check";
  label?: string | undefined;
  checks: readonly Check[];
}

export type Step = PromptStep | SwitchProjectStep | CheckStep;

/** `core` is the short default profile; `full` tasks are opt-in. */
export type TaskProfile = "core" | "full";

export interface Task {
  id: string;
  section: string;
  description: string;
  /** Default is `"full"`. Core tasks form the short default run. */
  profile?: TaskProfile | undefined;
  /** Default repetitions; the runner may override. */
  reps?: number | undefined;
  setup(ctx: TaskContext): Promise<void> | void;
  steps(ctx: TaskContext): readonly Step[];
}

export interface CheckOutcome {
  id: string;
  description: string;
  pass: boolean;
  score: number;
  weight: number;
  validity: boolean;
  gate: boolean;
  message?: string | undefined;
}

export type FailureKind = "none" | "run-error" | "validity" | "gate" | "partial";

export interface UsageTotals {
  tokens: number;
  durationMs: number;
  estimated: boolean;
}

export interface CleanupSummary {
  attempts: number;
  failures: number;
  messages: string[];
}

export interface TaskRunResult {
  taskId: string;
  section: string;
  description: string;
  harnessId: string;
  /** Seed used for this repetition. Optional for reports written before seeds were recorded. */
  seed?: string | undefined;
  rep: number;
  status: "ok" | "error";
  error?: string | undefined;
  checks: CheckOutcome[];
  /** 0..1, already zeroed when validity or a gate check fails. */
  score: number;
  validity: boolean;
  /** Why the task did not score 100. */
  failureKind: FailureKind;
  usage: TokenUsage;
  turns: number;
  durationMs: number;
  transcript: TurnRecord[];
  startedAt: string;
  finishedAt: string;
  cleanup?: CleanupSummary | undefined;
}

export interface SectionScore {
  section: string;
  /** 0..1 mean task score. Invalid and errored tasks count as zero. */
  score: number;
  tasks: number;
  validTasks: number;
  scoredChecks: number;
  validityFailures: number;
  usage: UsageTotals;
}

export interface ReportTotals extends UsageTotals {
  tasks: number;
  validTasks: number;
  errors: number;
  turns: number;
  failureKinds: Record<FailureKind, number>;
  cleanupFailures?: number | undefined;
}

export interface SeedScore {
  seed: string;
  overall: number;
  sections: SectionScore[];
  totals: ReportTotals;
}

export interface SuiteReport {
  harness: HarnessManifest;
  /** Which task profile was selected. */
  profile: TaskProfile;
  /** Base seed. */
  seed: string;
  /** All seeds used when the run contains more than one independent seed. */
  seeds?: string[] | undefined;
  /** Per-seed aggregates. */
  runs?: SeedScore[] | undefined;
  startedAt: string;
  finishedAt: string;
  results: TaskRunResult[];
  sections: SectionScore[];
  totals: ReportTotals;
  /** 0..1 unweighted mean of section scores. */
  overall: number;
}
