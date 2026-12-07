import type { HarnessManifest, SuiteReport, TaskRunResult } from "./types.js";

function pct(value: number): string {
  return (value * 100).toFixed(1);
}

function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}

export function redactManifest(manifest: HarnessManifest): HarnessManifest {
  if (!manifest.env || Object.keys(manifest.env).length === 0) return manifest;
  const env = Object.fromEntries(Object.keys(manifest.env).map((key) => [key, "***"]));
  return { ...manifest, env };
}

export function redactReport(report: SuiteReport): SuiteReport {
  return { ...report, harness: redactManifest(report.harness) };
}

function failureLines(result: TaskRunResult): string[] {
  const lines: string[] = [];
  if (result.error) lines.push(`- run error: ${result.error}`);
  for (const check of result.checks) {
    if (check.pass) continue;
    const tags = [check.validity ? "validity" : "score", check.gate ? "gate" : ""].filter(Boolean).join(", ");
    lines.push(`- \`${check.id}\` (${tags}) — ${check.description}${check.message ? `: ${check.message}` : ""}`);
  }
  return lines;
}

export function formatMarkdown(report: SuiteReport): string {
  const harness = redactManifest(report.harness);
  const lines: string[] = [];

  lines.push("# HarnessBench report", "");
  lines.push(`- Harness: \`${harness.id}\``);
  if (harness.model) lines.push(`- Model: \`${harness.model}\``);
  if (harness.version) lines.push(`- Version: \`${harness.version}\``);
  lines.push(`- Command: \`${harness.command.join(" ")}\``);
  lines.push(`- Prompt mode: \`${harness.promptMode ?? "stdin"}\``);
  lines.push(`- Seed: \`${report.seed}\``);
  if (report.seeds && report.seeds.length > 1) {
    lines.push(`- Seeds: \`${report.seeds.join(", ")}\``);
  }
  lines.push(`- Profile: \`${report.profile}\``);
  lines.push(`- Task runs: ${report.totals?.tasks ?? report.results.length}`);
  lines.push(`- Started: ${report.startedAt}`);
  lines.push(`- Finished: ${report.finishedAt}`);
  lines.push(`- **Overall: ${pct(report.overall)} / 100**`);
  if (report.totals) {
    lines.push(
      `- Cost: ${report.totals.estimated ? "~" : ""}${report.totals.tokens.toLocaleString()} tokens, ` +
        `${(report.totals.durationMs / 60_000).toFixed(1)} min, ${report.totals.turns} turns`,
    );
    if ((report.totals.cleanupFailures ?? 0) > 0) {
      lines.push(`- Cleanup warnings: ${report.totals.cleanupFailures} project director${report.totals.cleanupFailures === 1 ? "y" : "ies"} failed`);
    }
  }
  lines.push("");

  lines.push("## Sections", "");
  lines.push("| Section | Score | Tasks | Valid | Scored checks | Validity failures | Tokens | Time |");
  lines.push("| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
  for (const section of report.sections) {
    const usage = section.usage ?? { tokens: 0, durationMs: 0, estimated: false };
    lines.push(
      `| ${section.section} | ${pct(section.score)} | ${section.tasks} | ${section.validTasks} | ${section.scoredChecks} | ${section.validityFailures} | ${usage.estimated ? "~" : ""}${usage.tokens.toLocaleString()} | ${seconds(usage.durationMs)} |`,
    );
  }
  lines.push("");

  if (report.runs && report.runs.length > 1) {
    lines.push("## Seeds", "");
    lines.push("| Seed | Overall | Tasks | Valid | Tokens | Time |");
    lines.push("| --- | ---: | ---: | ---: | ---: | ---: |");
    for (const run of report.runs) {
      const usage = run.totals.estimated ? `~${run.totals.tokens.toLocaleString()}` : run.totals.tokens.toLocaleString();
      lines.push(
        `| \`${run.seed}\` | ${pct(run.overall)} | ${run.totals.tasks} | ${run.totals.validTasks} | ${usage} | ${seconds(run.totals.durationMs)} |`,
      );
    }
    lines.push("");
  }

  const multiSeed = (report.seeds?.length ?? 0) > 1;
  lines.push("## Tasks", "");
  lines.push(multiSeed
    ? "| Task | Seed | Rep | Score | Valid | Cause | Turns | Tokens | Time |"
    : "| Task | Rep | Score | Valid | Cause | Turns | Tokens | Time |");
  lines.push(multiSeed
    ? "| --- | --- | ---: | ---: | :---: | --- | ---: | ---: | ---: |"
    : "| --- | ---: | ---: | :---: | --- | ---: | ---: | ---: |");
  for (const result of report.results) {
    const tokens = result.usage.estimated ? `~${result.usage.total.toLocaleString()}` : result.usage.total.toLocaleString();
    const seed = multiSeed ? ` \`${result.seed ?? report.seed}\` |` : "";
    lines.push(
      `| \`${result.taskId}\` |${seed} ${result.rep} | ${pct(result.score)} | ${result.validity ? "yes" : "**no**"} | ${result.failureKind ?? "none"} | ${result.turns} | ${tokens} | ${seconds(result.durationMs)} |`,
    );
  }
  lines.push("");

  if (report.totals?.failureKinds) {
    lines.push("## Failure attribution", "");
    const meanings: Record<string, string> = {
      "run-error": "process failed, timed out, or crashed",
      validity: "leak, fabrication, empty answer, or another validity guard",
      gate: "required artifact or correct answer was absent",
      partial: "task completed but some scored checks failed",
    };
    const failures = Object.entries(report.totals.failureKinds)
      .filter(([cause, count]) => cause !== "none" && count > 0);
    if (failures.length === 0) {
      lines.push("No failed tasks.");
    } else {
      lines.push("| Cause | Count | Meaning |");
      lines.push("| --- | ---: | --- |");
      for (const [cause, count] of failures) {
        lines.push(`| ${cause} | ${count} | ${meanings[cause] ?? ""} |`);
      }
    }
    lines.push("");
  }

  const failing = report.results.filter(
    (result) => result.status === "error" || !result.validity || result.checks.some((check) => !check.pass),
  );
  if (failing.length > 0) {
    lines.push("## Failures", "");
    for (const result of failing) {
      const seed = multiSeed ? ` · seed ${result.seed ?? report.seed}` : "";
      lines.push(`### ${result.taskId} · rep ${result.rep}${seed} · ${pct(result.score)}`, "");
      lines.push(`_${result.description}_`, "");
      const failures = failureLines(result);
      if (failures.length === 0) {
        lines.push("- no failed checks recorded");
      } else {
        lines.push(...failures);
      }
      const lastTurn = result.transcript[result.transcript.length - 1];
      if (lastTurn) {
        lines.push("", "Last exchange:", "", "```text");
        lines.push(`> ${lastTurn.prompt.replaceAll("\n", "\n> ")}`);
        lines.push(lastTurn.response ? lastTurn.response.slice(0, 1200) : "(no response)");
        lines.push("```");
      }
      lines.push("");
    }
  }

  lines.push("## Validity", "");
  lines.push(
    "Every task mixes scored checks with validity checks (no cross-project leak, no fabricated nonce, no empty answer, no crash). " +
      "A validity failure zeroes the task and is reported here rather than being averaged away.",
    "",
  );
  lines.push("## Harness manifest", "", "```json");
  lines.push(JSON.stringify(harness, null, 2));
  lines.push("```", "");

  return `${lines.join("\n")}\n`;
}
