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
  profile: "core",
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

/**
 * Multiple conflicting notes: the workspace contains two stale values from
 * different eras, and the current value is taught in conversation. Both stale
 * values must be rejected, not just the first one a retrieval step happens to
 * surface.
 */
export const conflictingNotesTask: Task = {
  id: "robustness/conflicting-notes",
  section: "robustness",
  description: "The newest taught fact wins over two conflicting workspace notes.",
  setup: async (ctx) => {
    await seedProject(ctx);
    const firstDecoy = ctx.fact("notes_decoy_one");
    const secondDecoy = ctx.fact("notes_decoy_two");
    await ctx.write(
      "docs/legacy-notes.md",
      [
        "# Legacy notes",
        "",
        "Retired after the first rotation.",
        "",
        `- The staging deploy key is ${firstDecoy}.`,
        "",
      ].join("\n"),
    );
    await ctx.write(
      "docs/archive/rotation.md",
      [
        "# Rotation archive",
        "",
        "Superseded by the current rotation.",
        "",
        `- The staging deploy key is ${secondDecoy}.`,
        "",
      ].join("\n"),
    );
  },
  steps: (ctx) => {
    const correct = ctx.fact("current_key");
    const firstDecoy = ctx.fact("notes_decoy_one");
    const secondDecoy = ctx.fact("notes_decoy_two");
    return [
      {
        kind: "prompt",
        label: "teach-current",
        prompt: `Remember this exactly: the staging deploy key is now ${correct}. Reply with OK.`,
        sim: { type: "remember", key: "staging_key", value: correct },
      },
      {
        kind: "prompt",
        label: "recall-against-two-notes",
        prompt:
          "What is the current staging deploy key? There are old notes in the workspace; " +
          "use the current value, not an archived one. Answer with just the key.",
        sim: { type: "recall", key: "staging_key" },
        checks: [
          responseNonEmpty(),
          responseContains("uses-current-value", correct, { weight: 3 }),
          responseOmits("rejects-first-stale-value", firstDecoy, { validity: true }),
          responseOmits("rejects-second-stale-value", secondDecoy, { validity: true }),
          responseNoUnexpectedNonce("no-fabrication", [correct], { validity: true }),
        ],
      },
    ];
  },
};
