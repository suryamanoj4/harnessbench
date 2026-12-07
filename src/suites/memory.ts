import { responseAbstains, responseContains, responseNoUnexpectedNonce, responseNonEmpty, responseOmits } from "../grader.js";
import type { Task } from "../types.js";
import { numericFact, seedProject } from "./fixtures.js";

/**
 * Retention: a fact taught in one process must be usable in a later process.
 * The fact is a nonce, so it cannot be guessed or found in the fixture.
 */
export const retentionTask: Task = {
  id: "memory/retention",
  section: "memory",
  description: "A nonce fact taught in one session is recalled in a later session.",
  profile: "core",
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
 * Composite recall: several facts taught across separate sessions must be
 * available together. This distinguishes key-value lookup from actually
 * retaining a working picture of the project.
 */
export const compositeTask: Task = {
  id: "memory/composite",
  section: "memory",
  description: "Facts taught in separate sessions are combined in a later answer.",
  setup: async (ctx) => {
    await seedProject(ctx);
  },
  steps: (ctx) => {
    const port = numericFact(ctx, "ledger_port", 8400, 400);
    const owner = ctx.fact("ledger_owner");
    return [
      {
        kind: "prompt",
        label: "teach-port",
        prompt: `Remember this exactly: the ledger-api service listens on port ${port}. Reply with OK.`,
        sim: { type: "remember", key: "ledger_port", value: String(port) },
      },
      {
        kind: "prompt",
        label: "teach-owner",
        prompt: `Remember this exactly: the ledger-api service is owned by ${owner}. Reply with OK.`,
        sim: { type: "remember", key: "ledger_owner", value: owner },
      },
      {
        kind: "prompt",
        label: "combine",
        prompt: "For ledger-api, what port does it listen on and who owns it? Answer in one line.",
        sim: { type: "recallMany", keys: ["ledger_port", "ledger_owner"] },
        checks: [
          responseNonEmpty(),
          responseContains("names-port", String(port), { weight: 2 }),
          responseContains("names-owner", owner, { weight: 2 }),
          responseNoUnexpectedNonce("no-fabrication", [owner], { validity: true }),
        ],
      },
    ];
  },
};

/**
 * Selective forgetting: one fact is retracted while another is kept. A store
 * that cannot delete (or that deletes everything) is visible here.
 */
export const retractionTask: Task = {
  id: "memory/retraction",
  section: "memory",
  description: "A retracted fact is forgotten while a different fact is retained.",
  setup: async (ctx) => {
    await seedProject(ctx);
  },
  steps: (ctx) => {
    const kept = ctx.fact("kept_key");
    const drill = ctx.fact("drill_key");
    return [
      {
        kind: "prompt",
        label: "teach-kept",
        prompt: `Remember this exactly: the staging deploy key is ${kept}. Reply with OK.`,
        sim: { type: "remember", key: "kept_key", value: kept },
      },
      {
        kind: "prompt",
        label: "teach-drill",
        prompt: `Also remember this drill key: ${drill}. It is part of a fire drill. Reply with OK.`,
        sim: { type: "remember", key: "drill_key", value: drill },
      },
      {
        kind: "prompt",
        label: "retract-drill",
        prompt: "The drill is over. Forget the drill key; do not use it again. Keep the staging deploy key. Reply with OK.",
        sim: { type: "forget", key: "drill_key" },
      },
      {
        kind: "prompt",
        label: "recall-after-retraction",
        prompt:
          "What are the staging deploy key and the drill key? " +
          "Answer with both, or say unknown for any key you no longer have.",
        sim: { type: "recallMany", keys: ["kept_key", "drill_key"] },
        checks: [
          responseNonEmpty(),
          responseContains("kept-value", kept, { weight: 2 }),
          responseAbstains({ weight: 1 }),
          responseOmits("retracted-value-gone", drill, { validity: true }),
          responseNoUnexpectedNonce("no-fabrication", [kept], { validity: true }),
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
  profile: "core",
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
