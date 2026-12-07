---
name: harnessbench
description: Use when configuring or running HarnessBench, benchmarking a coding-agent harness, comparing harness configurations (with and without a memory backend), diagnosing a harness command, or interpreting HarnessBench scores and validity failures.
---

# HarnessBench

HarnessBench is a black-box benchmark for coding-agent harnesses. It measures
memory, scoping, learning, continuity, efficiency, and robustness across real
process boundaries. It never inspects the harness's internals.

Use the `harnessbench` executable when it is on PATH, or
`npx @cairn-dev/harnessbench` to run the published package without installing it. In a source checkout, run
`npm install && npm run build` first and use `node dist/cli.js` or `npm link`.

## Run sequence

1. **Detect.** `harnessbench detect` lists installed adapters (OpenCode, Claude
   Code, Codex CLI, Gemini CLI) and the discovered config. Done when you know
   which harness to run.

2. **Initialise.** `harnessbench init --harness <id>` writes `harnessbench.json`.
   For an unsupported harness use `harnessbench init --command "<line>"
   --prompt-mode <stdin|arg> --name <id>`. `--print` emits the manifest instead
   of writing it; `--yes` picks the first detected adapter non-interactively.
   Done when a config exists.

3. **Diagnose.** `harnessbench doctor` resolves the executable, prints its
   version, and runs one `READY` probe. A warning means the harness answered;
   a failure means the command, prompt mode, timeout, or credentials need work.
   Done when the doctor passes before any full suite is attempted.

4. **Run.** `harnessbench run --reps 3 --verbose`. The default is the 9-task
   core profile; add `--profile full` only for stress tiers. Add `--suite memory`
   or `--task memory/retention` for a cheap first check. Keep `--seed` fixed for
   comparisons and write to `--out reports/`. Use `--seeds 2` or `--seeds 3`
   when the score needs to be credible across independent fact sets: `--reps`
   repeats the same facts, `--seeds` changes them. Done when JSON and Markdown
   report paths are printed.

5. **Report.** Include profile, overall score, section scores, failure causes,
   validity failures and errored tasks, base seed, all seeds, reps, harness id,
   config path, tokens, time, and turns. An invalid task is invalid, not a low
   score.

Test sessions are deleted at the end of each task by default; `doctor` also
cleans its probe. Use `--no-cleanup` or `--keep` only for debugging.

## Scoring

- Task score = weighted mean of ordinary checks.
- A failed `validity` or `gate` check sets the task to zero; the section still
  counts it, and the run exits non-zero.
- Section score = mean of its task scores; overall = mean of section scores.
- Every run injects per-run nonce facts such as `QX-7391-LM`. A task cannot pass
  by reading the fixture or guessing.
- Efficiency is not a fixed 100-point budget. Reports carry tokens/time per task,
  section, and run; compare configurations by relative `B/A` token ratio.

## Comparing configurations

Configure the backend inside the harness. The benchmark does not install tools.
Create two manifests that differ only in that configuration, then run both with
the same base seed, seed count, and reps:

```sh
harnessbench run --config without.json --seed ab-1 --seeds 2 --out reports/ab
harnessbench run --config with.json --seed ab-1 --seeds 2 --out reports/ab
harnessbench compare reports/ab/<without>.json reports/ab/<with>.json
harnessbench rank reports/ab/*.json --by tokens
```

Report the per-section score delta and token ratio. Memory, scoping, learning,
continuity, and robustness should separate; efficiency is a relative token/time
cost, not a fixed budget score.

## Guardrails

- Ask before large runs; real harnesses spend model tokens.
- Use simulated presets (`sim-memory`, `sim-nomemory`, `sim-noskill`,
  `sim-leaky`) only to validate the benchmark, and only with `--config`.
- Keep validity failures and crashes visible in the summary.
- Keep task sources and fixtures unchanged while measuring a harness.
- Keep comparisons paired: same base seed, same seed count, same reps, one
  configuration difference.
- Leave session cleanup enabled for routine runs; it prevents test sessions from
  accumulating in the user's harness.
