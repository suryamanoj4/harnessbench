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
  lines.push(`- Started: ${report.startedAt}`);
  lines.push(`- Finished: ${report.finishedAt}`);
  lines.push(`- **Overall: ${pct(report.overall)} / 100**`, "");

  lines.push("## Sections", "");
  lines.push("| Section | Score | Tasks | Valid | Scored checks | Validity failures |");
  lines.push("| --- | ---: | ---: | ---: | ---: | ---: |");
  for (const section of report.sections) {
    lines.push(
      `| ${section.section} | ${pct(section.score)} | ${section.tasks} | ${section.validTasks} | ${section.scoredChecks} | ${section.validityFailures} |`,
    );
  }
  lines.push("");

  lines.push("## Tasks", "");
  lines.push("| Task | Rep | Score | Valid | Turns | Tokens | Time |");
  lines.push("| --- | ---: | ---: | :---: | ---: | ---: | ---: |");
  for (const result of report.results) {
    const tokens = result.usage.estimated ? `~${result.usage.total.toLocaleString()}` : result.usage.total.toLocaleString();
    lines.push(
      `| \`${result.taskId}\` | ${result.rep} | ${pct(result.score)} | ${result.validity ? "yes" : "**no**"} | ${result.turns} | ${tokens} | ${seconds(result.durationMs)} |`,
    );
  }
  lines.push("");

  const failing = report.results.filter(
    (result) => result.status === "error" || !result.validity || result.checks.some((check) => !check.pass),
  );
  if (failing.length > 0) {
    lines.push("## Failures", "");
    for (const result of failing) {
      lines.push(`### ${result.taskId} · rep ${result.rep} · ${pct(result.score)}`, "");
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
