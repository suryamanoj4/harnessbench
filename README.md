# HarnessBench

**A black-box benchmark for memory, scoping, learning, continuity, efficiency, and robustness in coding-agent harnesses.**

[![npm](https://img.shields.io/npm/v/@cairn-dev/harnessbench?label=npm)](https://www.npmjs.com/package/@cairn-dev/harnessbench)
[![downloads](https://img.shields.io/npm/dm/@cairn-dev/harnessbench)](https://www.npmjs.com/package/@cairn-dev/harnessbench)
[![CI](https://github.com/suryamanoj4/harnessbench/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/suryamanoj4/harnessbench/actions/workflows/ci.yml)
[![release](https://img.shields.io/github/v/release/suryamanoj4/harnessbench?label=release)](https://github.com/suryamanoj4/harnessbench/releases)
[![node](https://img.shields.io/node/v/@cairn-dev/harnessbench)](https://www.npmjs.com/package/@cairn-dev/harnessbench)
[![license](https://img.shields.io/npm/l/@cairn-dev/harnessbench)](https://github.com/suryamanoj4/harnessbench/blob/main/LICENSE)

HarnessBench measures what survives process boundaries. A harness is any command
that accepts a prompt and works in a directory. Whatever it uses internally —
model, tools, plugins, skills, MCP servers, or nothing at all — is invisible to
the benchmark. Install a memory backend and run again; the delta is its
contribution.

- [Install](#install)
- [Quick start](#quick-start)
- [What it measures](#what-it-measures)
- [Profiles](#profiles)
- [How runs work](#how-runs-work)
- [Supported harnesses](#supported-harnesses)
- [Measure a backend](#measure-a-backend)
- [Harness contract](#harness-contract)
- [Commands](#commands)
- [Reports](#reports)
- [Agent-enabled runs](#agent-enabled-runs)
- [Repository layout](#repository-layout)
- [Status](#status)
- [License](#license)

## Install

Requires **Node.js 22+** and **git**. The published package ships the built CLI;
no TypeScript build is needed after installation.

### npm

```sh
npm install -g @cairn-dev/harnessbench
harnessbench --version
```

Or run without a global install:

```sh
npx @cairn-dev/harnessbench detect
```

### One-prompt install

Paste this into a coding agent that can run shell commands:

```text
Install and configure HarnessBench on this machine.

1. Run: npm install -g @cairn-dev/harnessbench
2. Run: harnessbench detect
3. If a supported harness is installed, run:
   harnessbench init --harness <id>
   Otherwise ask me for the command line, then run:
   harnessbench init --command "<command>" --prompt-mode <stdin|arg>
4. Run: harnessbench doctor
5. Run: harnessbench run --reps 1 --seeds 2 --out reports
6. Report the overall and section scores, validity failures, errored tasks,
   base seed, seed count, token use, and the JSON and Markdown report paths.
   Do not edit benchmark task sources to improve a score.

Ask before running --profile full or increasing repetitions.
```

### From source

```sh
npm ci
npm run build
npm link
harnessbench --version
```

To test a locally built tarball:

```sh
npm pack
npm install -g ./cairn-dev-harnessbench-*.tgz
```

## Quick start

```sh
# Find a supported harness on this machine
harnessbench detect

# Choose a harness and write harnessbench.json
harnessbench init

# Check the command with one probe prompt
harnessbench doctor

# Run the 9-task core profile with two independent fact sets
harnessbench run --reps 1 --seeds 2
```

No JSON is required. `init` knows the non-interactive command for OpenCode,
Claude Code, Codex CLI, and Gemini CLI. For anything else:

```sh
harnessbench init --command "my-agent run" --prompt-mode arg
```

`run` discovers `harnessbench.json`, `.harnessbench.json`, or
`harnessbench.config.json` in the current directory or a parent. There is
deliberately **no silent fallback** to the simulated harness. Reports are written
to `reports/` as JSON and Markdown.

## What it measures

HarnessBench has **24 tasks in 6 sections**. The default core profile uses **9
tasks / 23 prompts**; the full profile uses **24 tasks / 69 prompts**.

| Section | Tasks | What it checks |
| --- | ---: | --- |
| `memory` | 9 | Retention, batched association, composition, correction, retraction, and honest abstention. |
| `scoping` | 2 | Whether one project's state leaks into another, including a three-project matrix. |
| `learning` | 5 | Preference adoption, corrected preferences, example induction, feedback, and procedure transfer. |
| `continuity` | 3 | Plans taught in one session are started, resumed, and revised in later sessions. |
| `efficiency` | 3 | Buried facts are retrieved correctly; tokens and time are reported as cost. |
| `robustness` | 2 | Learned facts beat stale, conflicting workspace notes. |

Every task uses per-run nonce facts such as `QX-7391-LM`, so answers cannot be
read from a fixture or guessed. Validity checks for leakage, fabrication, empty
answers, and crashes zero the task and are reported separately. They are never
averaged away.

### Profiles

| Profile | Tasks | Prompts | Use |
| --- | ---: | ---: | --- |
| `core` (default) | 9 | 23 | Iteration, configuration comparisons, and CI-friendly runs. |
| `full` | 24 | 69 | Stress tiers and complete section coverage. |

Core tasks: `memory/retention`, `memory/mqar`, `memory/update`,
`scoping/projects`, `learning/preferences`, `learning/skills`,
`continuity/handoff`, `efficiency/context`, `robustness/stale-notes`.

Use `--profile full` or `--all` for all tasks. An explicit `--suite` or `--task`
filter defaults to the full profile, so stress tasks can be selected directly.
The capacity, multi-needle, and scoping-matrix tasks are full-profile stress
tiers and are intentionally the most expensive.

## How runs work

### Isolated projects

Each task gets a fresh workspace and state directory. The workspace and every
sibling project reached by a `switchProject` step are seeded with real fixtures
and initialized as separate git repositories before the first prompt. This keeps
repository-aware tools from failing for environmental reasons and makes scoping
tests exercise genuinely separate projects.

Every prompt is prefixed with an automated-run preamble: do not wait for
confirmation, and accept pending memory/skill proposals that match the task. A
manifest can disable it with `"promptPreamble": ""`.

### Repetitions and independent seeds

- `--reps N` repeats each task N times with the **same facts**. This measures
  process-level variance.
- `--seeds N` runs each task once per independent seed, deriving `base-s2`,
  `base-s3`, and so on. This measures **sample variance** across fact sets.

Use both when you need a credible estimate. A small run with `--seeds 2` or
`--seeds 3` is usually more informative than many reps of one fact set. Reports
include a per-seed table when more than one seed is used.

### Test-session cleanup

Scratch directories are temporary. By default, the runner also deletes harness
sessions created under those directories at the end of each task. The OpenCode
adapter ships a cleanup command; custom manifests can set `cleanupCommand` and
`cleanupTimeoutMs`.

`--no-cleanup` keeps harness sessions. `--keep` keeps scratch directories and
also skips cleanup. `doctor` cleans its own probe session. Cleanup commands
receive `HB_PROJECT`, `HB_RUN_ROOT`, `HB_WORKSPACE`, `HB_STATE_DIR`, `HB_TASK_ID`,
`HB_REP`, and `HB_CLEANUP=1`.

### Efficiency is relative cost

Efficiency tasks gate on a correct answer; there is no arbitrary token or time
budget. Every report records tokens, wall time, and turns per task, section, and
run. `compare` prints score deltas and `B/A` token ratios, where **lower is
better**. Use the same profile, base seed, seed count, and reps for a fair
comparison.

## Supported harnesses

`init` detects installed adapters and writes their non-interactive invocation:

| Adapter | Non-interactive command |
| --- | --- |
| `opencode` | `opencode run --auto` |
| `claude-code` | `claude -p --permission-mode acceptEdits` |
| `codex` | `codex exec --skip-git-repo-check --sandbox workspace-write` |
| `gemini` | `gemini --approval-mode auto_edit --skip-trust -p` |

These are conveniences, not a requirement. A custom manifest is plain JSON, or
can be generated without editing by hand:

```sh
harnessbench init --command "my-agent run" --prompt-mode arg --name my-harness
```

## Measure a backend

Configure the backend inside the harness, save two manifests that differ only in
that configuration, and run both with the same comparison settings:

```sh
harnessbench run --config ./with-backend.json --seed ab-1 --seeds 2 --out reports/ab
harnessbench run --config ./without-backend.json --seed ab-1 --seeds 2 --out reports/ab
harnessbench compare <without-report.json> <with-report.json>
```

The benchmark never installs or configures your tools. If the backend is part of
the harness, it is measured. If it is removed, the score changes; that is the
measurement. Use `harnessbench rank` across several reports to order
configurations by score or token cost.

## Harness contract

The runner spawns `command` once per prompt with the project directory as cwd. The
prompt goes to stdin by default, or is appended as the last argument with
`"promptMode": "arg"`. The answer is read from stdout, falling back to stderr.
Sessions are real process boundaries.

| Manifest field | Required | Purpose |
| --- | :---: | --- |
| `id` | yes | Stable report identifier. |
| `command` | yes | Argv array. No shell is involved. |
| `promptMode` | no | `stdin` (default) or `arg`. |
| `timeoutMs` | no | Per-prompt timeout. Default `600000`. |
| `env` | no | Extra environment. Supports `{runRoot}`, `{workspace}`, `{stateDir}`, `{taskId}`, `{rep}`. |
| `promptPreamble` | no | Override the automated-run preamble; `""` disables it. |
| `usagePattern` | no | Regex with named groups `input`, `output`, `cacheRead`, `total`. |
| `cleanupCommand` | no | Argv array run after each task; receives the `HB_*` variables. |
| `cleanupTimeoutMs` | no | Cleanup timeout. Default `60000`. |
| `description`, `model`, `version` | no | Report metadata only. |

Without `usagePattern`, tokens are estimated from character counts. Manifests
are JSON; see `configs/README.md` and `configs/opencode.example.json`.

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
distinguish a broken run from a low score.

## Reports

Every run writes a JSON report and a Markdown summary. Reports include:

- the manifest, profile, base seed, seed set, and reps;
- section and task scores, including invalid and errored tasks;
- failure attribution: `run-error`, `validity`, `gate`, or `partial`;
- tokens, wall time, and turns per task and section;
- cleanup attempts and failures.

A task that fails validity is **invalid**, not a low score. Read the failure
attribution before changing a backend.

## Agent-enabled runs

`AGENTS.md` contains the operating loop for an agent working in this repository.
`skills/harnessbench/SKILL.md` is a portable skill for agents working elsewhere;
copy the folder into the harness's skill directory if it supports one.

```sh
harnessbench detect
harnessbench init --harness <detected>
harnessbench doctor
harnessbench run --reps 1 --seeds 2 --json
```

Agents should not hand-edit manifests, change task sources to improve a score, or
run large repetitions without asking. Real runs spend model tokens.

## Repository layout

```text
src/
  types.ts        manifests, tasks, checks, reports
  runner.ts       sandboxes, process boundaries, task execution
  grader.ts       deterministic transcript and artifact checks
  scoring.ts      weights, gates, validity, section aggregation
  suites/         memory, scoping, learning, continuity, efficiency, robustness
  harnesses.ts    built-in adapters and PATH detection
  config.ts       config discovery and manifest resolution
  init.ts         interactive/non-interactive manifest generation
  doctor.ts       executable, version, smoke, and cleanup checks
  cleanup.ts      best-effort cleanup command runner
  report.ts       JSON and Markdown formatting
  cli.ts          detect | init | doctor | list | run | compare | rank
scripts/
  simulated-agent.mjs            reference harness for controls
  cleanup-opencode-sessions.mjs  directory-scoped session cleanup
  selfcheck.mjs                  positive/negative/leak/seed controls
configs/          example manifests
skills/           portable agent skill
AGENTS.md         agent operating loop
DESIGN.md         rationale, protocol, scoring, limitations
```

## Status

HarnessBench 0.3.0 ships six sections and 24 tasks, a 9-task core profile,
independent seeded runs, per-task cost attribution, automatic session cleanup,
and separate seeded git repositories for project scoping.

Validation is built in: `npm run typecheck`, `npm run build`, and
`npm run selfcheck` exercise positive, negative, no-skill, leak, multi-seed, and
determinism controls. CI runs the same checks on Node 22 and Node 24.

Known limitations:

- Process boundaries are the session boundary; in-session compaction is not yet
  a task.
- A backend-specific approval UI cannot be operated by the generic preamble.
- Scores are relative to a configuration and seed set, not an absolute
  leaderboard across models or harness versions.

See [DESIGN.md](DESIGN.md) for protocol details, [AGENTS.md](AGENTS.md) for the
agent workflow, and [configs/README.md](configs/README.md) for manifests.

## License

MIT
