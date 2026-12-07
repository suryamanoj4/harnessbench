# HarnessBench

A neutral, reproducible benchmark for persistent memory and skill learning in coding-agent harnesses.

HarnessBench is intentionally separate from any one memory backend. It measures the behavior users care about:

- Does a user preference survive into a fresh session?
- Does it remain correct after context refresh, compaction, or fork?
- Does one project leak memory into another?
- Does a learned skill improve held-out tasks after approval?
- Are base skills left untouched before an approval?
- How much context, latency, and storage does the behavior cost?

## Status

Early scaffold. The first suite will cover preference persistence and skill consolidation with a no-memory baseline and Cairn as one backend.

## Planned layout

```text
scenarios/   deterministic prompts, fixtures, and graders
harnesses/   adapters for OpenCode, Claude Code, Codex, and baseline
backends/    memory backends under test, including Cairn
runner/      sandbox, orchestration, and result capture
reports/     generated JSON and Markdown results
```

## Non-goals

- General coding-agent capability
- Model quality comparisons
- Hidden or proprietary evaluation data

Every advertised result should include the harness version, backend version, model, sample size, pass criteria, and raw results.

## License

MIT
