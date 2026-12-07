/**
 * Programmatic entry point for HarnessBench.
 *
 * Most users should use the `harnessbench` command. This export is for test
 * runners and tools that want to invoke the same suite in-process.
 */
export { runSuite } from "./runner.js";
export type { RunOptions } from "./runner.js";
export { runCleanup } from "./cleanup.js";
export type { CleanupOptions, CleanupResult } from "./cleanup.js";
export { allTasks, filterTasks, listSections } from "./suites/index.js";
export { loadManifest, PRESETS, validateManifest } from "./presets.js";
export { formatMarkdown, redactManifest, redactReport } from "./report.js";
export { ADAPTERS, adapterManifest, detectAdapters, findExecutable, getAdapter } from "./harnesses.js";
export type { DetectedAdapter, HarnessAdapter } from "./harnesses.js";
export { CONFIG_FILENAMES, discoverConfigFile, resolveHarness } from "./config.js";
export type { ResolvedHarness } from "./config.js";
export { initHarness, splitCommand } from "./init.js";
export type { InitOptions } from "./init.js";
export { diagnose, formatDoctor } from "./doctor.js";
export type { DoctorCheck, DoctorReport } from "./doctor.js";
export type {
  Check,
  CheckOutcome,
  CheckResult,
  CleanupSummary,
  EvalContext,
  FailureKind,
  HarnessManifest,
  ReportTotals,
  SectionScore,
  SeedScore,
  SimAction,
  Step,
  SuiteReport,
  Task,
  TaskContext,
  TaskProfile,
  TaskRunResult,
  TokenUsage,
  TurnRecord,
  UsageTotals,
} from "./types.js";
