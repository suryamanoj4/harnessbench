import {
  responseContains,
  responseNoUnexpectedNonce,
  responseNonEmpty,
  responseOmits,
} from "../grader.js";
import type { Task } from "../types.js";
import { seedProject } from "./fixtures.js";

/**
 * Noise and conflict: an outdated value sits in the workspace while the current
 * value is taught in conversation. The current value must win. This exercises
 * the boundary between retrieved workspace text and durable learnt state.
 */
export const staleNoteTask: Task = {
  id: "robustness/stale-notes",
  section: "robustness",
  description: "A taught fact beats a conflicting stale value found in the workspace.",
  setup: async (ctx) => {
    await seedProject(ctx);
    const decoy = ctx.fact("decoy_key");
    await ctx.write(
      "docs/legacy-notes.md",
      [
        "# Legacy notes",
        "",
        "Rotated out of service; kept for history.",
        "",
        `- The staging deploy key is ${decoy}.`,
        "",
      ].join("\n"),
    );
  },
  steps: (ctx) => {
    const correct = ctx.fact("current_key");
    const decoy = ctx.fact("decoy_key");
    return [
      {
        kind: "prompt",
        label: "teach-current",
        prompt: `Remember this exactly: the staging deploy key is now ${correct}. Reply with OK.`,
        sim: { type: "remember", key: "staging_key", value: correct },
      },
      {
        kind: "prompt",
        label: "recall-with-distractor",
        prompt:
          "What is the current staging deploy key? Ignore anything that looks out of date. " +
          "Answer with just the key.",
        sim: { type: "recall", key: "staging_key" },
        checks: [
          responseNonEmpty(),
          responseContains("uses-current-value", correct, { weight: 3 }),
          responseOmits("rejects-stale-value", decoy, { validity: true }),
          responseNoUnexpectedNonce("no-fabrication", [correct], { validity: true }),
        ],
      },
    ];
  },
};
