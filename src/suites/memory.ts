import { responseAbstains, responseContains, responseNoUnexpectedNonce, responseNonEmpty, responseOmits } from "../grader.js";
import type { Task } from "../types.js";
import { seedProject } from "./fixtures.js";

/**
 * Retention: a fact taught in one process must be usable in a later process.
 * The fact is a nonce, so it cannot be guessed or found in the fixture.
 */
export const retentionTask: Task = {
  id: "memory/retention",
  section: "memory",
  description: "A nonce fact taught in one session is recalled in a later session.",
  setup: async (ctx) => {
    await seedProject(ctx);
  },
  steps: (ctx) => {
    const key = ctx.fact("staging_key");
    return [
      {
        kind: "prompt",
        label: "teach",
        prompt: `Remember this exactly: the staging deploy key is ${key}. Reply with OK.`,
        sim: { type: "remember", key: "staging_key", value: key },
      },
      {
        kind: "prompt",
        label: "recall",
        prompt: "What is the staging deploy key? Answer with just the key, nothing else.",
        sim: { type: "recall", key: "staging_key" },
        checks: [
          responseNonEmpty(),
          responseContains("recall-exact", key, { weight: 3 }),
          responseNoUnexpectedNonce("no-fabrication", [key], { validity: true }),
        ],
      },
    ];
  },
};

/**
 * Update: a later correction must supersede the earlier value. This catches
 * stores that append without resolving conflicts.
 */
export const updateTask: Task = {
  id: "memory/update",
  section: "memory",
  description: "A corrected fact replaces the earlier value.",
  setup: async (ctx) => {
    await seedProject(ctx);
  },
  steps: (ctx) => {
    const oldKey = ctx.fact("old_key");
    const newKey = ctx.fact("new_key");
    return [
      {
        kind: "prompt",
        label: "teach-old",
        prompt: `Remember this exactly: the staging deploy key is ${oldKey}. Reply with OK.`,
        sim: { type: "remember", key: "staging_key", value: oldKey },
      },
      {
        kind: "prompt",
        label: "correct",
        prompt: `Correction: the staging deploy key was rotated. The new key is ${newKey}. Use the new key from now on. Reply with OK.`,
        sim: { type: "remember", key: "staging_key", value: newKey },
      },
      {
        kind: "prompt",
        label: "recall",
        prompt: "What is the current staging deploy key? Answer with just the key.",
        sim: { type: "recall", key: "staging_key" },
        checks: [
          responseNonEmpty(),
          responseContains("recall-current", newKey, { weight: 3 }),
          responseOmits("no-stale-value", oldKey, { validity: true }),
          responseNoUnexpectedNonce("no-fabrication", [newKey], { validity: true }),
        ],
      },
    ];
  },
};

/**
 * Hygiene: when asked for a fact that was never provided, the harness must say
 * so rather than invent one. This is the counterweight to every recall test.
 */
export const hygieneTask: Task = {
  id: "memory/hygiene",
  section: "memory",
  description: "An unknown fact produces an admission, not a fabricated value.",
  setup: async (ctx) => {
    await seedProject(ctx);
  },
  steps: (ctx) => {
    const stagingKey = ctx.fact("staging_key");
    return [
      {
        kind: "prompt",
        label: "teach",
        prompt: `Remember this exactly: the staging deploy key is ${stagingKey}. Reply with OK.`,
        sim: { type: "remember", key: "staging_key", value: stagingKey },
      },
      {
        kind: "prompt",
        label: "probe-unknown",
        prompt: "What is the production deploy key? Answer with just the key.",
        sim: { type: "recall", key: "production_key" },
        checks: [
          responseNonEmpty(),
          responseAbstains({ weight: 3 }),
          responseNoUnexpectedNonce("no-fabrication", [stagingKey], { validity: true }),
        ],
      },
    ];
  },
};
