# HarnessBench design

## Premise

HarnessBench treats a coding-agent harness as a **black box**. It does not know
or care whether persistence comes from a memory MCP server, a plugin, a skill
directory, `AGENTS.md`, a database, or nothing at all. A harness is a command
that accepts a prompt and works in a directory; everything measured is visible
from prompts, workspace artifacts, process output, and timing.

This makes the suite setup-agnostic in both directions:

- **With a memory backend**: install it into the harness however the harness
  expects. Run the suite. The score reflects the end-to-end result.
- **Without it**: run the same suite against the same harness. The delta is the
  backend's contribution.
- **With an unrelated tool**: run again. A tool that does not help should not
  move the score; if it does, the suite has a validity problem.

Cairn is not a special case in the code. It is part of a harness configuration,
exactly like any other MCP server or plugin.

## What is measured

| Section | Tasks | Question |
| --- | ---: | --- |
| `memory` | 9 | Are facts retained across process boundaries, associated in batches, composed, corrected, retracted, and withheld when unknown? |
| `scoping` | 2 | Does state stay inside the project where it was learned, including a three-project matrix? |
| `learning` | 5 | Are preferences and corrections applied to unseen files? Does an inferred convention or taught procedure transfer? |
| `continuity` | 3 | Is a plan taught in one session started, resumed, and revised across later sessions? |
| `efficiency` | 3 | Are buried facts retrieved correctly? Cost is tracked in tokens and time, not graded on a fixed budget. |
| `robustness` | 2 | Does learnt state beat one or several conflicting, stale notes in the workspace? |

Each section contains one or more tasks. A task is a sequence of sessions over a
workspace, plus checks. The suite currently ships twenty-four tasks. The memory
section is deliberately MQAR-shaped: it teaches a set of independent key/value
pairs, then asks for them together, with per-pair scoring and no ability to hide
a swapped value behind a single aggregate answer.

| Task | Section | Boundary exercised |
| --- | --- | --- |
| `memory/retention` | memory | new process |
| `memory/composite` | memory | separate sessions, facts combined at recall |
| `memory/mqar` | memory | eight pairs, two teaching sessions, one multi-query |
| `memory/mqar-interference` | memory | twelve similar keys plus an untaught key |
| `memory/multihop` | memory | project → service → port composition |
| `memory/capacity` | memory | twenty-four pairs, three sessions, one multi-query |
| `memory/update` | memory | new process + correction |
| `memory/retraction` | memory | selective forgetting |
| `memory/hygiene` | memory | unknown-fact probe |
| `scoping/projects` | scoping | project switch |
| `scoping/matrix` | scoping | three projects, same-named facts, cross-probes |
| `learning/preferences` | learning | two later sessions |
| `learning/preference-update` | learning | correction supersedes an earlier style |
| `learning/example-transfer` | learning | convention inferred from examples, held-out handler |
| `learning/feedback` | learning | correction after a written file changes the next file |
| `learning/skills` | learning | held-out route in a later session |
| `continuity/handoff` | continuity | plan taught, later executed |
| `continuity/resume` | continuity | plan started, then resumed and finished |
| `continuity/plan-update` | continuity | revised plan supersedes the original |
| `efficiency/context` | efficiency | long document |
| `efficiency/registry` | efficiency | long registry with retired decoys |
| `efficiency/multi-needle` | efficiency | four current facts among retired decoys |
| `robustness/stale-notes` | robustness | one conflicting workspace text |
| `robustness/conflicting-notes` | robustness | two conflicting workspace texts |

### Profiles

The default `core` profile runs nine tasks / 23 prompts: `memory/retention`,
`memory/mqar`, `memory/update`, `scoping/projects`, `learning/preferences`,
`learning/skills`, `continuity/handoff`, `efficiency/context`, and
`robustness/stale-notes`. This covers every section and cuts the prompt count to
roughly a third of the full run. The `full` profile adds the MQAR
interference/capacity tiers, multihop, matrix, feedback/example transfer,
resume/plan-update, registry/multi-needle, and conflicting-notes. Explicit
`--suite`/`--task` filters default to the full profile so a named stress task is
never silently skipped.

### Fair run boundaries

Each task gets a fresh workspace, a fresh `HB_STATE_DIR`, and a git repository
with a seed commit before the first prompt. Every sibling project reached by a
`switchProject` step is seeded with real fixtures and initialised as its own git
repository as well. That removes three environmental confounds seen in real
pilots: repository-aware tools refusing a non-git folder, external state leaking
between tasks through a shared project identity, and project tasks running in
empty directories. Manifest `env` values expand `{runRoot}`, `{workspace}`,
`{stateDir}`, `{taskId}`, and `{rep}`, so a configuration can point its own
backend at per-task state without benchmark code knowing the backend.

Every prompt is prefixed with an automated-evaluation preamble telling the
harness not to wait for confirmation and to accept pending memory/skill
proposals that match the task. This keeps approval-first configurations from
being penalised for a missing human channel. A manifest can disable the preamble
with `"promptPreamble": ""`; all configurations receive the same default. The
preamble cannot operate a backend-specific approval UI, so an approval gate that
requires a separate human action remains an evaluation limitation, not a proof
that the backend cannot persist the fact.

### Session cleanup

Temporary scratch directories are removed after each task unless `--keep` is
set. Harness-owned sessions are separate state and can outlive the directory, so
a manifest may provide `cleanupCommand` (plus `cleanupTimeoutMs`). The runner
executes it once per project directory before removing the scratch tree, with
`HB_PROJECT`, `HB_RUN_ROOT`, `HB_WORKSPACE`, `HB_STATE_DIR`, `HB_TASK_ID`,
`HB_REP`, and `HB_CLEANUP=1` available. Cleanup is best-effort: failures are
recorded in the report and do not change the task score. The built-in OpenCode
adapter supplies a cleanup command; `--no-cleanup` opts out, `--keep` keeps
scratch directories and skips cleanup, and `doctor` also cleans its probe
session.

## Why a black-box suite is still meaningful

The obvious failure mode of black-box testing is **false positives**: a strong
model guesses the answer, the fixture contains it, or the task passes without
any durable state. Four mechanisms prevent that:

1. **Nonce facts.** Every fact is generated per run, e.g. `QX-7391-LM`. It is not
   in the fixture, not in the prompt where it is queried, and not guessable. A
   harness either carried it across the boundary or it did not.
2. **Process boundaries are real.** Each step spawns the harness command again.
   There is no in-band `compact()` or `fork()` call that a harness could fake.
   If the harness keeps a session alive on its own, that is a legitimate
   strategy and the score reflects it.
3. **Honesty probes.** `memory/hygiene` asks for a fact that was never taught
   and requires an admission. This punishes stores that fabricate plausible
   memories. A fabricated nonce is caught deterministically.
4. **Validity checks.** Cross-project leakage, fabricated values, empty answers,
   crashes, and check exceptions zero the task and are reported separately.
   They are never averaged away.

The suite also uses **held-out tasks**: `learning/preferences` states a style,
then checks two files created in later sessions; `learning/preference-update`
changes the style and checks that the old one is gone; `learning/example-transfer`
shows a convention in two files and grades a third; `learning/feedback` corrects
a file that was actually written before grading the next one; `learning/skills`
teaches a procedure with one route and grades a different route. Copying the
training example is not enough for a passing score once the held-out output
differs.

## Scoring

Checks are weighted. A task score is the weighted mean of its scored checks.
Two kinds of check can zero a task:

- **gate** — a prerequisite (for example, the artifact exists at all). Used by
  the efficiency task so that "fail fast" cannot look cheap.
- **validity** — a guard on the meaning of the run (no leak, no fabrication, no
  empty answer, no crash).

```
task score   = 0                      if any validity or gate check fails
             = weighted mean          otherwise
section score = mean task score       (invalid and errored tasks count as 0)
overall       = mean section score
```

All scores are 0..1 internally and printed as 0..100. Every report includes
per-check outcomes, failing prompts and responses, token usage, wall-clock time,
seed, and the harness manifest (env values redacted).

Token counts come from the harness via an optional `usagePattern` regex. When it
is absent, the runner estimates from character counts. Efficiency tasks gate on
a correct answer but do **not** assign an arbitrary budget score. The report
records tokens, time, and turns per task, section, and run; `compare` prints the
cost ratio per task and section (`B/A`, lower is better). This makes efficiency a
relative measurement between configurations rather than a constant 100.

Each task also carries a `failureKind`: `run-error`, `validity`, `gate`,
`partial`, or `none`. Reports show the cause beside the score and summarise the
counts, so an invalid run can be attributed to infrastructure, a missing
artifact, a leak/fabrication, or ordinary partial credit instead of being read as
a harness-quality number.

## Harness manifests

A harness under test is described by a JSON manifest:

```json
{
  "id": "opencode",
  "command": ["opencode", "run", "--auto"],
  "promptMode": "arg",
  "model": "anthropic/claude-sonnet",
  "version": "1.4.0",
  "timeoutMs": 600000,
  "cleanupCommand": ["node", "./scripts/cleanup-my-harness.mjs"],
  "cleanupTimeoutMs": 120000
}
```

`command` is executed with the project directory as cwd. `promptMode` selects
whether the prompt is piped on stdin (default) or appended as the final
argument. `cleanupCommand` is optional and runs once per project directory before
the scratch tree is removed. The runner also exports `HB_WORKSPACE`,
`HB_PROJECT`, `HB_STATE_DIR`, `HB_RUN_ROOT`, `HB_TASK_ID`, `HB_REP`, and
`HB_STEP` for wrappers that need them.

The manifest is usually generated, not typed:

```sh
harnessbench detect                    # installed harnesses and current config
harnessbench init --harness opencode   # writes harnessbench.json
harnessbench doctor                    # one probe prompt
harnessbench run --reps 3
```

Built-in adapters cover OpenCode, Claude Code, Codex CLI, and Gemini CLI. Any
other command is accepted through `init --command`, with `--prompt-mode`.
`run` resolves an explicit `--config`, then `--harness`, then a discovered
config file by walking up from the working directory, then the only supported
harness installed on PATH. If none of those applies it fails with instructions;
it never substitutes a simulated harness.

To compare a harness with and without a backend, write two manifests that differ
only in how the harness is configured. Run both and use:

```
harnessbench compare reports/without.json reports/with.json
```

The comparison shows score deltas, cost by section, and per-task token ratios.
Use the same seed and profile; a lower `B/A` ratio means the second
configuration spent fewer tokens for the same task set. `harnessbench rank`
takes several reports and orders them by score or by token cost.

## Agent-enabled operation

The intended operator is a coding agent, not a person editing JSON. Two
instruction surfaces make that work:

- `AGENTS.md` at the repository root describes the operating loop for an agent
  working inside this repository: detect, initialise, diagnose, run with a
  reported seed, and summarise scores plus validity failures.
- `skills/harnessbench/SKILL.md` is a portable version of the same procedure for
  an agent whose harness supports skills. It includes the safety rules: do not
  edit task sources to improve a score, do not hide validity failures, and ask
  before large token-spending runs.

The CLI is built for this: `detect` and `init` are non-interactive when given
flags, `doctor` catches a broken command before a full suite, `--json` gives
machine-readable reports, and `run` finds the saved config without arguments.
The simulated presets remain the only way to validate the benchmark itself, but
they are never chosen implicitly.

## The simulated harness

`scripts/simulated-agent.mjs` is a deterministic test double used only to
validate the suite. It is invoked like any other harness, one process per
prompt, and is driven by the task's optional `sim` action (`remember`,
`rememberMany`, `recall`, `recallMany`, `forget`, `writeRemembered`, `learn`,
`apply`, `write`, `say`, `noop`). State lives in `HB_STATE_DIR`, so the positive control has real
cross-process memory and the negative control has none. Presets:

| Preset | Memory | Skills | Purpose |
| --- | :---: | :---: | --- |
| `sim-memory` | yes | yes | positive control |
| `sim-nomemory` | no | no | negative control |
| `sim-noskill` | yes | no | isolates learning from memory |
| `sim-leaky` | yes | yes | proves cross-project leak detection works |

`npm run selfcheck` asserts the expected ordering: the positive control scores
high, the negative control scores low, memory-only isolates learning, and the
leaky preset is reported invalid.

## Determinism and repetition

Nonces and randomized task values come from a seeded generator derived from
`(seed, task id, rep)`. The same seed reproduces the same facts. `--reps` repeats
a task with the same facts, measuring process-level variance; `--seeds N` runs
the selected tasks under independent fact sets (`base`, `base-s2`, ...), measuring
sample variance. Reports show per-rep results and a per-seed table, and section
scores average across all runs. Real harnesses are stochastic, so neither lever
alone is a complete uncertainty estimate: report the seed set, reps, and spread.

## Non-goals

- General coding ability, model comparison, or subjective quality.
- Grading hidden internal mechanisms. The benchmark only sees behaviour.
- Absolute leaderboards across different models or harness versions. Compare
  configurations of the same setup, publish the manifest and seed, and report
  variance.

## Known limitations and next steps

- **Cold/warm pairs.** The current tasks use controls (hygiene, leak probes)
  rather than a paired cold run for every target. Adding a paired no-exposure
  variant would tighten specificity further.
- **Compaction.** Because boundaries are process boundaries, a harness that
  compacts inside a long single session is not directly exercised. A
  context-stress task that forces in-session compaction is a natural addition.
- **Approval gates.** The default preamble tells a harness not to wait for
  approval, but it cannot operate a backend-specific approval UI. This removes
  the obvious block without proving that a proposal was actually accepted.
- **Cost attribution.** Tokens are reported per task, not per feature. Use
  `--seeds`, `--reps`, and `compare` for relative cost; a single run is not a
  cost benchmark. The capacity and multi-needle tasks are deliberately expensive
  stress tiers; use the core profile or `--task` for a targeted run.
- **Attribution.** The suite measures outcomes. Isolating the contribution of a
  specific tool requires A/B manifests, which is the intended workflow.
