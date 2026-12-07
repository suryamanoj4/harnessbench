import type { Check, CheckOutcome, CheckResult, SectionScore, TaskRunResult } from "./types.js";

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

export function toOutcome(check: Check, result: CheckResult): CheckOutcome {
  const score = result.pass ? clamp01(result.score ?? 1) : 0;
  return {
    id: check.id,
    description: check.description,
    pass: result.pass,
    score,
    weight: check.weight,
    validity: check.validity,
    gate: check.gate,
    message: result.message,
  };
}

export interface TaskScore {
  score: number;
  validity: boolean;
}

/** Weighted mean of scored checks, zeroed by a validity or gate failure. */
export function scoreTask(outcomes: readonly CheckOutcome[]): TaskScore {
  const validity = outcomes.filter((outcome) => outcome.validity).every((outcome) => outcome.pass);
  const gateFailed = outcomes.some((outcome) => outcome.gate && !outcome.pass);
  const scored = outcomes.filter((outcome) => !outcome.validity);
  const totalWeight = scored.reduce((total, outcome) => total + outcome.weight, 0);
  const raw = totalWeight === 0
    ? 1
    : scored.reduce((total, outcome) => total + outcome.score * outcome.weight, 0) / totalWeight;
  return {
    score: validity && !gateFailed ? clamp01(raw) : 0,
    validity,
  };
}

export function summarizeSections(results: readonly TaskRunResult[]): SectionScore[] {
  const sections = [...new Set(results.map((result) => result.section))];
  return sections.map((section) => {
    const rows = results.filter((result) => result.section === section);
    const score = rows.length === 0
      ? 0
      : rows.reduce((total, row) => total + row.score, 0) / rows.length;
    return {
      section,
      score,
      tasks: rows.length,
      validTasks: rows.filter((row) => row.validity).length,
      scoredChecks: rows.reduce(
        (total, row) => total + row.checks.filter((check) => !check.validity).length,
        0,
      ),
      validityFailures: rows.filter((row) => !row.validity).length,
    };
  });
}

export function overallScore(sections: readonly SectionScore[]): number {
  if (sections.length === 0) return 0;
  return sections.reduce((total, section) => total + section.score, 0) / sections.length;
}
