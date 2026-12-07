# HarnessBench

A black-box benchmark for **memory, learning, continuity, and efficiency** in
coding-agent harnesses.

HarnessBench does not know how your agent stores state. It gives the whole
configured harness — model, tools, plugins, skills, MCP servers, or nothing at
all — a series of multi-session tasks with unguessable facts and grades what
comes out. Install a memory backend and run again: the delta is its
contribution.

## Install

```sh
npm install -g @cairn-dev/harnessbench
harnessbench --version
```

Or run it without a global install:

```sh
npx @cairn-dev/harnessbench detect
```

The package ships the built CLI, the suite, and the simulated control harness;
no TypeScript build is needed after installation. If the registry package is not
available yet, install the tarball:

```sh
npm pack
npm install -g ./cairn-dev-harnessbench-0.2.1.tgz
```

For development from a checkout:

```sh
npm install
npm run build
npm link        # makes the `harnessbench` command available
```

## Quick start

```sh
# Find a harness this machine can run
harnessbench detect

# Choose one and write harnessbench.json (interactive)
harnessbench init

# Check the command with one probe prompt
harnessbench doctor

# Run the core suite (9 tasks, roughly a third of the full prompt count)
harnessbench run --reps 3

# Run every task (24 tasks, about 30–40 min)
harnessbench run --profile full --reps 3
```

No JSON is required. `init` knows the non-interactive invocation for OpenCode,
Claude Code, Codex CLI, and Gemini CLI. For anything else:

```sh
harnessbench init --command "my-agent run" --prompt-mode arg
```

In a script, `harnessbench init --harness opencode` skips the picker. `run`
discovers `harnessbench.json` (or `.harnessbench.json`, or
`harnessbench.config.json`) in the current directory or a parent. There is
deliberately **no silent fallback** to the simulated harness.

To validate the benchmark itself from a checkout:

```sh
harnessbench run --config sim-memory     # positive control
harnessbench run --config sim-nomemory   # negative control
npm run selfcheck
```

Reports are written to `reports/` as JSON and Markdown.

## What it measures

| Section | Tasks | Question |
| --- | ---: | --- |
| `memory` | 9 | Are facts retained, associated in batches, composed, corrected, retracted, and withheld when unknown? |
| `scoping` | 2 | Does one project's state leak into another, including a three-project matrix? |
| `learning` | 5 | Are preferences and corrections applied to unseen files? Does a convention or procedure transfer? |
| `continuity` | 3 | Is a plan taught in one session started, resumed, and revised in later sessions? |
| `efficiency` | 3 | Are buried facts retrieved correctly? Tokens and time are reported as cost and ranked relatively. |
| `robustness` | 2 | Does learnt state beat one or several stale conflicting notes in the workspace? |

The 24 tasks use per-run nonce facts (`QX-7391-LM`), so a task cannot pass by
reading the fixture or guessing. Validity checks for leakage, fabrication, empty
answers, and crashes zero the task and are reported separately — they are never
averaged away.

### Profiles

`core` is the default: **9 tasks, 23 prompts**, covering every section without
the stress tiers. It uses roughly a third of the full run's prompts and is the
recommended run for iteration and configuration comparison.

| Section | Core task |
| --- | --- |
| memory | `memory/retention`, `memory/mqar`, `memory/update` |
| scoping | `scoping/projects` |
| learning | `learning/preferences`, `learning/skills` |
| continuity | `continuity/handoff` |
| efficiency | `efficiency/context` |
| robustness | `robustness/stale-notes` |

Use `--profile full` or `--all` for all 24 tasks. An explicit `--suite` or
`--task` filter defaults to the full profile, so selecting a stress task actually
runs it.

### Fair run boundaries

Every task runs in a fresh workspace with its own `HB_STATE_DIR`. The workspace
and every sibling project reached by a `switchProject` step are seeded with real
fixtures and initialised as separate git repositories before the first prompt.
This keeps repository-aware tools (indexers, project-scoped memory) from failing
for environment reasons rather than harness behaviour, and makes the scoping
tasks exercise genuinely separate projects. The default prompt preamble also
tells the harness that this is an automated run: do not wait for approval, and
accept pending memory/skill proposals that match the task. Set
`"promptPreamble": ""` in a manifest to disable it.

### Repetitions and independent seeds

There are two ways to repeat a run, and they answer different questions:

- `--reps N` repeats each task N times with the same seed. The facts are
  identical across reps, so this measures process-level run variance.
- `--seeds N` runs each task once per independent seed, deriving
  `<seed>-s2`, `<seed>-s3`, and so on. The facts differ between seeds, so this
  measures sample variance and makes a score less dependent on one lucky nonce
  set.

Reports include a per-seed table when more than one seed is used. Use both when
you need a credible estimate: a small run with `--seeds 2` or `--seeds 3` is
usually more informative than many reps of one fact set.

### Test-session cleanup

The workspace and state directory are temporary. By default, the runner also
deletes harness sessions created under those temporary directories at the end
of each task, before removing the scratch tree. The built-in OpenCode adapter
ships a cleanup command for this; custom manifests can set `cleanupCommand` and
`cleanupTimeoutMs` to provide the same hook.

`--no-cleanup` keeps the harness sessions, and `--keep` keeps the scratch
directories and also skips cleanup. `doctor` cleans up its probe session too.
The cleanup command receives `HB_PROJECT`, `HB_RUN_ROOT`, `HB_WORKSPACE`,
`HB_STATE_DIR`, `HB_TASK_ID`, `HB_REP`, and `HB_CLEANUP=1`.

### Intensive recall kit

The memory section borrows its shape from MQAR-style associative recall: teach a
set of independent key/value pairs, then query them together in a later process.
`memory/mqar` uses eight pairs, `memory/mqar-interference` uses twelve similar
keys plus one key that was never taught, `memory/multihop` chains two facts, and
`memory/capacity` uses twenty-four pairs across three teaching sessions. Each
pair is graded independently, so a swapped answer loses exactly the pairs it got
wrong. The rest of the suite has matching stress tiers: a three-project scoping
matrix, example-induction and post-write feedback, resumable and revised plans,
a four-needle retrieval task, and two conflicting stale notes.

The capacity, multi-needle, and matrix tasks are full-profile stress tiers; they
are intentionally the most expensive. Select them by id with `--task` when you
want a targeted stress result rather than a broad run.

## Test a real harness

The normal path is three commands:

```sh
harnessbench init --harness opencode   # or run `init` with no args
harnessbench doctor
harnessbench run --reps 3 --verbose
```

Built-in adapters:

| Adapter | Non-interactive command |
| --- | --- |
| `opencode` | `opencode run --auto` |
| `claude-code` | `claude -p --permission-mode acceptEdits` |
| `codex` | `codex exec --skip-git-repo-check --sandbox workspace-write` |
| `gemini` | `gemini --approval-mode auto_edit --skip-trust -p` |

These are conveniences. A custom manifest is still just JSON, or generate one
without editing it by hand:

```sh
harnessbench init --command "my-agent run" --prompt-mode arg --name my-harness
```

To measure a backend's effect, configure the harness with the backend, save a
config, configure it without the backend, save another config, and run both with
the same seed:

```sh
harnessbench run --config configs/with-cairn.json --seed ab-1 --seeds 2 --out reports/ab
harnessbench run --config configs/without-cairn.json --seed ab-1 --seeds 2 --out reports/ab
harnessbench compare <without-report.json> <with-report.json>
```

The benchmark never configures your tools. If Cairn is installed in the harness,
it is part of the harness. If it is removed, the score changes; that is the
measurement.

### Efficiency is cost, not a 100-point score

The efficiency tasks gate on a correct answer; there is no arbitrary token or
time budget. Every report records tokens, wall time, and turns per task, section,
and run. `compare` prints the cost delta and a `B/A` ratio per section and per
task, where **lower is better**. Use the same seed set (base seed and seed
count), reps, and profile for a fair relative comparison. Use `harnessbench rank` across several reports to order
configurations by score or by token cost.

### Harness contract

The runner spawns `command` once per prompt, with the project directory as cwd.
The prompt goes to stdin by default, or is appended as the last argument with
`"promptMode": "arg"`. The answer is read from stdout (falling back to stderr).
Sessions are real process boundaries; if a harness keeps its own session alive,
that is its choice.

Optional manifest fields: `description`, `env`, `model`, `version`,
`timeoutMs`, `promptPreamble`, `usagePattern` (a regex with named groups
`input`, `output`, `cacheRead`, `total` for token accounting),
`cleanupCommand`, and `cleanupTimeoutMs`. Without `usagePattern`, tokens are
estimated from character counts. `env` values support the placeholders
`{runRoot}`, `{workspace}`, `{stateDir}`, `{taskId}`, and `{rep}` for per-task
isolation. Set `"promptPreamble": ""` to disable the automated-run/approval
preamble. A custom harness that creates sessions outside its cwd can provide a
`cleanupCommand`; the built-in OpenCode adapter already does.

### Presets

| Preset | Memory | Skills | Purpose |
| --- | :---: | :---: | --- |
| `sim-memory` | yes | yes | positive control |
| `sim-nomemory` | no | no | negative control |
| `sim-noskill` | yes | no | isolates learning |
| `sim-leaky` | yes | yes | proves leak detection |

These use `scripts/simulated-agent.mjs` and exist to validate the suite, not to
score real agents.

## Agent-enabled runs

The repository is designed to be driven by a coding agent. `AGENTS.md` contains
the operating procedure: detect, init, doctor, run, then report score, validity
failures, seed, and config. `skills/harnessbench/SKILL.md` is a portable skill
for agents working outside this repository; copy the folder into the harness's
skill directory if it supports one.

Typical agent loop:

```sh
harnessbench detect
harnessbench init --harness <detected>
harnessbench doctor
harnessbench run --reps 3 --json
```

The agent should not hand-edit manifests, change task sources to improve a
score, or run large repetitions without asking: real runs spend model tokens.

## Commands

```sh
harnessbench detect [--json]
harnessbench init [--harness id | --command "line"] [--name id] [--out file]
                  [--prompt-mode stdin|arg] [--timeout ms] [--force] [--print] [--yes]
harnessbench doctor [--config preset|file | --harness id] [--json]
harnessbench list [--json]
harnessbench run [--config preset|file | --harness id] [--profile core|full] [--all]
                 [--suite a,b] [--task id] [--reps n] [--seed value] [--seeds n]
                 [--out dir] [--keep] [--no-cleanup] [--verbose] [--json]
harnessbench compare <a.json> <b.json>
harnessbench rank <report.json...> [--by score|tokens]
```

`run` exits non-zero if any task errored or failed a validity check, so CI can
catch broken runs separately from low scores.

## Repository layout

```
src/
  types.ts        manifests, tasks, checks, reports
  runner.ts       sandbox, process boundaries, task execution
  grader.ts       deterministic transcript and artifact checks
  scoring.ts      weights, gates, validity, section aggregation
  suites/         memory, scoping, learning, continuity, efficiency, robustness
  harnesses.ts    built-in non-interactive adapters and PATH detection
  config.ts       config discovery and manifest resolution
  init.ts         `init`: pick a harness and write a manifest
  doctor.ts       `doctor`: one probe prompt before a full run
  cleanup.ts      best-effort harness-session cleanup hook
  report.ts       JSON and Markdown
  cli.ts          detect | init | doctor | list | run | compare | rank
  index.ts        programmatic API for importing the suite
scripts/
  simulated-agent.mjs   reference harness for suite self-tests
  cleanup-opencode-sessions.mjs  deletes sessions under a run root
  selfcheck.mjs         asserts the suite's controls behave correctly
configs/          example real-harness manifests
skills/           portable agent skill
AGENTS.md         instructions an agent can follow in this repository
DESIGN.md         rationale, protocol, scoring, limitations
```

## Status

The six sections and 24 tasks work end-to-end against the reference harness,
including drift and leak controls. The default core profile runs 9 tasks in a
fraction of the time; the full profile retains the stress tiers. Reports include
per-task cost, failure attribution, and per-seed results; `compare` ranks token
cost relative to a baseline. Temporary harness sessions are cleaned up by
default, and project tasks run in genuinely separate, seeded git repositories.
Next: in-session compaction, approval-channel modelling, and multi-configuration
pilots.

## License

MIT
