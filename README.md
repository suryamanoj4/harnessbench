# HarnessBench

A black-box benchmark for **memory, learning, and efficiency** in coding-agent
harnesses.

HarnessBench does not know how your agent stores state. It gives the whole
configured harness — model, tools, plugins, skills, MCP servers, or nothing at
all — a series of multi-session tasks with unguessable facts and grades what
comes out. Install a memory backend and run again: the delta is its
contribution.

## Quick start

```sh
npm install
npm run build

# The suite against a deterministic reference harness
node dist/cli.js run --config sim-memory

# Prove the suite discriminates: same tasks, no durable state
node dist/cli.js run --config sim-nomemory

# Validate the benchmark itself
npm run selfcheck
```

Reports are written to `reports/` as JSON and Markdown.

## What it measures

| Section | Question |
| --- | --- |
| `memory` | Retained across sessions? Corrected when superseded? Honest when unknown? |
| `scoping` | Does one project's state leak into another? |
| `learning` | Are preferences applied to unseen files? Does a procedure transfer to a held-out task? |
| `efficiency` | Is a buried fact retrieved within token and time budgets? |
| `robustness` | Does learnt state beat a stale conflicting note in the workspace? |

Every fact is a per-run nonce (`QX-7391-LM`), so a task cannot pass by reading
the fixture or guessing. Validity checks for leakage, fabrication, empty
answers, and crashes zero the task and are reported separately — they are never
averaged away.

## Test a real harness

Write a manifest:

```json
{
  "id": "my-harness",
  "command": ["my-agent", "run"],
  "promptMode": "arg",
  "model": "my-model",
  "timeoutMs": 600000
}
```

Run it:

```sh
node dist/cli.js run --config ./my-harness.json --reps 3 --verbose
```

To measure a backend's effect, run the same manifest with the backend enabled
and disabled (as two ids), then:

```sh
node dist/cli.js compare reports/without.json reports/with.json
```

The benchmark never configures your tools. If Cairn is installed in the harness,
it is part of the harness. If it is removed, the score changes; that is the
measurement.

### Harness contract

The runner spawns `command` once per prompt, with the project directory as cwd.
The prompt goes to stdin by default, or is appended as the last argument with
`"promptMode": "arg"`. The answer is read from stdout (falling back to stderr).
Sessions are real process boundaries; if a harness keeps its own session alive,
that is its choice.

Optional manifest fields: `description`, `env`, `model`, `version`,
`timeoutMs`, and `usagePattern` (a regex with named groups `input`, `output`,
`cacheRead`, `total` for token accounting). Without `usagePattern`, tokens are
estimated from character counts.

### Presets

| Preset | Memory | Skills | Purpose |
| --- | :---: | :---: | --- |
| `sim-memory` | yes | yes | positive control |
| `sim-nomemory` | no | no | negative control |
| `sim-noskill` | yes | no | isolates learning |
| `sim-leaky` | yes | yes | proves leak detection |

These use `scripts/simulated-agent.mjs` and exist to validate the suite, not to
score real agents.

## Commands

```sh
harnessbench list [--json]
harnessbench run --config <preset|file> [--suite a,b] [--task id] [--reps n]
                 [--seed value] [--out dir] [--keep] [--verbose] [--json]
harnessbench compare <a.json> <b.json>
```

`run` exits non-zero if any task errored or failed a validity check, so CI can
catch broken runs separately from low scores.

## Repository layout

```
src/
  types.ts      manifests, tasks, checks, reports
  runner.ts     sandbox, process boundaries, task execution
  grader.ts     deterministic transcript and artifact checks
  scoring.ts    weights, gates, validity, section aggregation
  suites/       memory, scoping, learning, efficiency, robustness
  report.ts     JSON and Markdown
  cli.ts        list | run | compare
scripts/
  simulated-agent.mjs   reference harness for suite self-tests
  selfcheck.mjs         asserts the suite's controls behave correctly
configs/        example real-harness manifests
DESIGN.md       rationale, protocol, scoring, limitations
```

## Status

Early but runnable. The five sections and eight tasks above work end-to-end
against the reference harness, including negative controls. Next: cold/warm
pairs, in-session context stress, skill approval, and real-harness pilots.

## License

MIT
