# Harness manifests

Each file here is an example manifest for a real harness. Prefer generating one:

```sh
node dist/cli.js init --harness opencode
node dist/cli.js doctor
node dist/cli.js run --reps 3 --verbose
```

To use an example directly:

```sh
node dist/cli.js run --config ./configs/opencode.example.json --reps 3 --verbose
```

## Measuring a backend (for example Cairn)

The benchmark does not configure tools. To measure a backend's contribution,
configure it inside the harness, make two manifests that differ only in that
setup, and compare the reports:

```sh
node dist/cli.js init --harness opencode --out configs/opencode-without-cairn.json --name opencode-without-cairn
# then copy it to opencode-with-cairn.json and enable the backend in the harness
node dist/cli.js run --config configs/opencode-without-cairn.json --seed ab-1 --reps 3 --out reports/ab
node dist/cli.js run --config configs/opencode-with-cairn.json --seed ab-1 --reps 3 --out reports/ab
node dist/cli.js compare reports/ab/<without-report>.json reports/ab/<with-report>.json
```

Use the same `--seed` and `--reps` for both sides. A backend with real durable
state should separate `memory`, `scoping`, `learning`, `continuity`, and
`robustness`; `efficiency` can improve too, but it has no hard dependency on
durable state.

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

Without `usagePattern`, the runner estimates tokens from character counts and
labels them approximate. Put model or agent selection flags directly in
`command`; the `model` field is metadata only.
