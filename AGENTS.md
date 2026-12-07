# Working in HarnessBench

HarnessBench is a black-box benchmark for coding-agent harnesses. A harness is
any command that accepts a prompt and works in a directory. The benchmark
measures what survives process boundaries: memory, scoping, learning,
continuity, efficiency, and robustness. It never inspects a harness's internals.

## Operating a benchmark run

Follow these steps in order. Each step has a completion criterion.

1. **Build if source.** The published package ships the built CLI. In a source
   checkout, run `npm install` and `npm run build` if `dist/cli.js` is missing or
   stale, then use `node dist/cli.js` or `npm link`. Done when
   `harnessbench --version` prints a version.

2. **Detect.** Run `harnessbench detect`. Done when you know which supported
   adapters are installed and whether a config file was found.

3. **Initialise.** If no config exists, run `harnessbench init --harness
   <id>` for a detected adapter or `harnessbench init --command "<line>"
   --prompt-mode <stdin|arg>` for anything else. Add `--name` for a stable
   report id. Done when `harnessbench.json` exists or `init --print` produced a
   manifest you can pass with `--config`.

4. **Diagnose.** Run `harnessbench doctor`. Done when it prints `Doctor
   passed.` A `warn` about the probe reply is acceptable when the harness
   answered; a `fail` is not. Fix the command, prompt mode, timeout, or
   credentials, then rerun. Do not change task sources to make the doctor pass.

5. **Run.** Use `harnessbench run --reps 3 --verbose` for a real harness: this
   is the 9-task core profile. Use `--profile full` only when the stress tiers
   are needed. Start with `--suite memory --reps 1` when checking plumbing.
   Keep `--seed` fixed for comparisons and `--out` inside `reports/`. Add
   `--seeds 2` or `--seeds 3` when the score needs to be credible across
   independent fact sets: `--reps` repeats the same facts, `--seeds` changes
   them. Done when both the JSON and Markdown report paths are printed.

6. **Report.** State: profile, overall score, each section score, failure causes,
   validity failures and errored tasks, base seed, all seeds, reps, harness id,
   config path, tokens, time, and turns. Treat an invalid task as invalid, not
   as a low score. Done when a reader can reproduce the run from the report and
   the config.

Test sessions are deleted at the end of each task by default. `doctor` also
cleans its probe session. Use `--no-cleanup` to keep sessions, or `--keep` to
keep both sessions and scratch directories for debugging.

Real runs spend model tokens. The core profile cuts the prompt count to about a
third of the full run; ask before raising `--reps`, running the full profile
repeatedly, or benchmarking several harnesses. The simulated presets are free
and are for validating the benchmark, not for scoring an agent.

## Measuring a backend

Configure the backend inside the harness; the benchmark does not install or
detect tools. Run the same profile, base seed, seed count, and reps with two
manifests that differ only in that configuration, then use `harnessbench compare
<without.json> <with.json>`. Done when both reports are valid and the score delta
and token ratio are reported per section. `memory`, `scoping`, `learning`,
`continuity`, and `robustness` should separate; efficiency is a relative
token/time cost, not a fixed budget score.

## Repository map

- `src/runner.ts`: isolated workspace per task, one process per prompt, HB_*
  environment variables, timeouts, report assembly.
- `src/suites/*.ts`: task definitions. Each task has `setup(ctx)` and `steps(ctx)`
  built from `prompt`, `switchProject`, and `check`. Facts come from
  `ctx.fact(name)`, which produces per-run nonces.
- `src/grader.ts`: deterministic checks. `validity` and `gate` zero a task;
  ordinary checks are weighted.
- `src/scoring.ts`: task and section aggregation.
- `src/cleanup.ts`: best-effort cleanup command runner used after each task.
- `src/harnesses.ts`: built-in non-interactive adapters and PATH lookup.
- `src/config.ts`: config discovery and manifest resolution.
- `src/init.ts`, `src/doctor.ts`, `src/cli.ts`: operator-facing commands.
- `scripts/simulated-agent.mjs`: deterministic reference harness for controls.
- `scripts/selfcheck.mjs`: asserts positive, negative, no-skill, and leak
  controls, multi-seed runs, and determinism.
- `scripts/cleanup-opencode-sessions.mjs`: directory-scoped deletion of
  OpenCode sessions created under a run root.
- `DESIGN.md`: rationale and limitations. `README.md`: user-facing usage.

## Changing the benchmark

Add a task in the matching suite file, export it, and append it to `allTasks`
in `src/suites/index.ts`. Set `profile: "core"` only if it belongs in the short
default run; otherwise it is full-only. Use nonces for every answer and add
validity checks for leakage or fabrication. If the task uses `switchProject`,
seed the sibling project with `seedProjectAt` so it lands under the run root
rather than the workspace. Keep task prompts independent of fixture text that
could reveal the answer. Then run:

```sh
npm run typecheck
npm run build
npm run selfcheck
harnessbench run --config sim-memory --suite <section> --reps 1
harnessbench run --config sim-nomemory --suite <section> --reps 1
```

Done when both controls behave as expected: the positive control scores high
and the negative control does not. Preserve the established style: two-space
indentation, named exports, explicit return types, no provider abstraction, and
no dependency on a specific memory tool.

## Guardrails

- Keep the suite setup-agnostic: measure outcomes through prompts and files.
- Keep validity and gate failures visible in every summary.
- Keep fixtures and prompts free of the nonce values they query.
- Keep the simulator explicit: never fall back to it silently.
- Keep temporary harness sessions out of the user's workspace: rely on the
  default cleanup and do not disable it for routine runs.
- Report what happened, including invalid runs and errors, before suggesting a
  fix.
