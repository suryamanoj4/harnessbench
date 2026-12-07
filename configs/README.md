# Harness manifests

Each file here is an example manifest for a real harness. Prefer generating one:

```sh
harnessbench init --harness opencode
harnessbench doctor
harnessbench run --reps 3 --verbose
```

To use an example directly:

```sh
harnessbench run --config ./configs/opencode.example.json --reps 3 --verbose
```

## Measuring a backend (for example Cairn)

The benchmark does not configure tools. To measure a backend's contribution,
configure it inside the harness, make two manifests that differ only in that
setup, and compare the reports:

```sh
harnessbench init --harness opencode --out configs/opencode-without-cairn.json --name opencode-without-cairn
# then copy it to opencode-with-cairn.json and enable the backend in the harness
harnessbench run --config configs/opencode-without-cairn.json --seed ab-1 --seeds 2 --out reports/ab
harnessbench run --config configs/opencode-with-cairn.json --seed ab-1 --seeds 2 --out reports/ab
harnessbench compare reports/ab/<without-report>.json reports/ab/<with-report>.json
```

Use the same profile, base `--seed`, `--seeds`, and `--reps` for both sides.
`--reps` repeats the same facts; `--seeds` changes the facts and is the stronger
check when the core profile is small. A backend with real durable state should
separate `memory`, `scoping`, `learning`, `continuity`, and `robustness`;
efficiency is reported as relative token/time cost, not a fixed budget score.

If the harness takes its configuration from the environment rather than a file,
add it to `env` in both manifests — for example, one enabling the backend and one
disabling it. Reports redact `env` values, so the manifests remain safe to share
but the report cannot prove what was configured. Keep the manifests alongside
the report for that.

## Manifest fields

| Field | Meaning |
| --- | --- |
| `id` | Label used in reports and comparisons. |
| `description` | Optional human-readable note. |
| `command` | Executable plus fixed arguments. Spawned once per prompt. |
| `promptMode` | `stdin` (default) or `arg` (append prompt as the last argument). |
| `env` | Extra environment variables. Values are redacted in reports. |
| `model`, `version` | Metadata for the report; not passed to the command. |
| `timeoutMs` | Per-process timeout. |
| `usagePattern` | Regex with named groups `input`, `output`, `cacheRead`, `total` for token accounting. |
| `cleanupCommand` | Optional command run once per project directory before scratch removal, for harness-owned sessions. |
| `cleanupTimeoutMs` | Timeout for `cleanupCommand` (default 60000). |

Without `usagePattern`, the runner estimates tokens from character counts and
labels them approximate. Put model or agent selection flags directly in
`command`; the `model` field is metadata only.

The built-in OpenCode adapter includes a session cleanup command that removes
OpenCode sessions whose directory is under the temporary run root. A custom
manifest can provide its own `cleanupCommand`; it receives `HB_PROJECT`,
`HB_RUN_ROOT`, `HB_WORKSPACE`, `HB_STATE_DIR`, `HB_TASK_ID`, `HB_REP`, and
`HB_CLEANUP=1`. Use `--no-cleanup` to keep sessions for debugging.
