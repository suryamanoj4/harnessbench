# Harness manifests

Each file here is an example manifest for a real harness. Copy one, adjust the
command, and run:

```sh
node dist/cli.js run --config ./configs/opencode.example.json --reps 3 --verbose
```

## Measuring a backend (for example Cairn)

The benchmark does not configure tools. To measure a backend's contribution,
configure it inside the harness, make two manifests that differ only in that
setup, and compare the reports:

```sh
node dist/cli.js run --config ./configs/opencode-without-cairn.json --out reports/ab
node dist/cli.js run --config ./configs/opencode-with-cairn.json --out reports/ab
node dist/cli.js compare reports/ab/*-without-cairn.json reports/ab/*-with-cairn.json
```

Use the same `--seed` and `--reps` for both sides. If the backend is real, the
memory, scoping, learning, and robustness sections should separate; efficiency
may not, because it does not require durable state.

## Manifest fields

| Field | Meaning |
| --- | --- |
| `id` | Label used in reports and comparisons. |
| `command` | Executable plus fixed arguments. Spawned once per prompt. |
| `promptMode` | `stdin` (default) or `arg` (append prompt as the last argument). |
| `env` | Extra environment variables. Values are redacted in reports. |
| `model`, `version` | Metadata for the report; not passed to the command. |
| `timeoutMs` | Per-process timeout. |
| `usagePattern` | Regex with named groups `input`, `output`, `cacheRead`, `total` for token accounting. |

Without `usagePattern`, the runner estimates tokens from character counts and
labels them approximate. Put model or agent selection flags directly in
`command`; the `model` field is metadata only.
