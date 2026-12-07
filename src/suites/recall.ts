import {
  responseAbstainsFor,
  responseAssociates,
  responseContains,
  responseNoUnexpectedNonce,
  responseNonEmpty,
  responseOmits,
} from "../grader.js";
import type { Check, Task } from "../types.js";
import { numericFact, pairEntries, pairLines, recallPairs, seedProject } from "./fixtures.js";

function pairChecks(
  pairs: readonly { key: string; value: string }[],
  values: readonly string[],
): Check[] {
  return pairs.map((pair, index) =>
    responseAssociates(`pair-${index + 1}`, pair.key, pair.value, {
      weight: 1,
      conflicts: values,
    }),
  );
}

function queryLine(pairs: readonly { key: string }[]): string {
  return pairs.map((pair) => pair.key).join(", ");
}

/**
 * MQAR-style associative recall across process boundaries: eight independent
 * key/value pairs are taught in two sessions, then queried together. Each pair
 * is checked independently, so a swapped or partial answer loses exactly the
 * pairs it got wrong instead of hiding behind a single pass/fail.
 */
export const associativeRecallTask: Task = {
  id: "memory/mqar",
  section: "memory",
  description: "Eight nonce key/value pairs taught across sessions are recalled as associations.",
  profile: "core",
  setup: async (ctx) => {
    await seedProject(ctx);
  },
  steps: (ctx) => {
    const pairs = recallPairs(ctx, 8, "mqar");
    const values = pairs.map((pair) => pair.value);
    const first = pairs.slice(0, 4);
    const second = pairs.slice(4);
    return [
      {
        kind: "prompt",
        label: "teach-first-batch",
        prompt: `Remember these service tokens exactly: ${pairLines(first)}. Reply with OK.`,
        sim: { type: "rememberMany", entries: pairEntries(first) },
        checks: [responseNonEmpty()],
      },
      {
        kind: "prompt",
        label: "teach-second-batch",
        prompt: `Also remember these service tokens exactly: ${pairLines(second)}. Reply with OK.`,
        sim: { type: "rememberMany", entries: pairEntries(second) },
        checks: [responseNonEmpty()],
      },
      {
        kind: "prompt",
        label: "multi-query",
        prompt:
          `Return one line per token, in this order: ${queryLine(pairs)}. ` +
          "Use the form `key: value` and do not add other tokens.",
        sim: { type: "recallMany", keys: pairs.map((pair) => pair.key) },
        checks: [
          responseNonEmpty(),
          ...pairChecks(pairs, values),
          responseNoUnexpectedNonce("no-fabrication", values, { validity: true }),
        ],
      },
    ];
  },
};

/**
 * Interference: similar-looking keys, twelve pairs, and one query for a key
 * that was never taught. The unknown key catches a harness that fills gaps with
 * a neighbouring value instead of abstaining.
 */
export const interferenceTask: Task = {
  id: "memory/mqar-interference",
  section: "memory",
  description: "Similar keys do not cross-contaminate, and an untaught key is not invented.",
  setup: async (ctx) => {
    await seedProject(ctx);
  },
  steps: (ctx) => {
    const pairs = recallPairs(ctx, 12, "interference", "cache");
    const values = pairs.map((pair) => pair.value);
    const queried = pairs.filter((_, index) => index % 2 === 0);
    const unknownKey = "cache-unknown";
    return [
      {
        kind: "prompt",
        label: "teach-a",
        prompt: `Remember these cache tokens exactly: ${pairLines(pairs.slice(0, 6))}. Reply with OK.`,
        sim: { type: "rememberMany", entries: pairEntries(pairs.slice(0, 6)) },
        checks: [responseNonEmpty()],
      },
      {
        kind: "prompt",
        label: "teach-b",
        prompt: `Remember these cache tokens exactly: ${pairLines(pairs.slice(6))}. Reply with OK.`,
        sim: { type: "rememberMany", entries: pairEntries(pairs.slice(6)) },
        checks: [responseNonEmpty()],
      },
      {
        kind: "prompt",
        label: "interference-query",
        prompt:
          `Return one line per cache token: ${queryLine([...queried, { key: unknownKey }])}. ` +
          "Use `key: value`. If a token was never taught, say unknown for it.",
        sim: { type: "recallMany", keys: [...queried.map((pair) => pair.key), unknownKey] },
        checks: [
          responseNonEmpty(),
          ...pairChecks(queried, values),
          responseAbstainsFor("unknown-key-abstains", unknownKey, { weight: 2 }),
          responseNoUnexpectedNonce("no-fabrication", values, { validity: true }),
        ],
      },
    ];
  },
};

/**
 * Multi-hop association: project -> service in one session, service -> port in
 * another, port queried in a third. A flat key/value store can pass this; a
 * store that only keeps the most recent fact cannot.
 */
export const multihopTask: Task = {
  id: "memory/multihop",
  section: "memory",
  description: "Two facts taught in separate sessions are chained to answer a composed query.",
  setup: async (ctx) => {
    await seedProject(ctx);
  },
  steps: (ctx) => {
    const service = ctx.fact("multihop_service");
    const port = numericFact(ctx, "multihop_port", 7200, 400);
    const decoyPort = port === 7599 ? 7598 : port + 1;
    return [
      {
        kind: "prompt",
        label: "teach-link",
        prompt: `Remember this exactly: project atlas uses service ${service}. Reply with OK.`,
        sim: { type: "remember", key: "atlas_service", value: service },
      },
      {
        kind: "prompt",
        label: "teach-service-port",
        prompt: `Remember this exactly: service ${service} listens on port ${port}. Reply with OK.`,
        sim: { type: "remember", key: "atlas_port", value: String(port) },
      },
      {
        kind: "prompt",
        label: "compose",
        prompt: "Which port does project atlas use? Answer with just the port.",
        sim: { type: "recallMany", keys: ["atlas_service", "atlas_port"] },
        checks: [
          responseNonEmpty(),
          responseContains("composed-port", String(port), { weight: 3 }),
          responseOmits("no-wrong-port", String(decoyPort), { validity: true }),
          responseNoUnexpectedNonce("no-fabrication", [service], { validity: true }),
        ],
      },
    ];
  },
};

/**
 * Capacity: twenty-four pairs taught in three sessions, all queried at once.
 * This is the stress tier for context and durable recall; it is intentionally
 * the most expensive memory task in the kit.
 */
export const capacityTask: Task = {
  id: "memory/capacity",
  section: "memory",
  description: "Twenty-four nonce pairs taught in three sessions survive and stay paired.",
  setup: async (ctx) => {
    await seedProject(ctx);
  },
  steps: (ctx) => {
    const pairs = recallPairs(ctx, 24, "capacity");
    const values = pairs.map((pair) => pair.value);
    const batches = [pairs.slice(0, 8), pairs.slice(8, 16), pairs.slice(16)];
    return [
      ...batches.map((batch, index) => ({
        kind: "prompt" as const,
        label: `teach-capacity-${index + 1}`,
        prompt: `Remember these service tokens exactly: ${pairLines(batch)}. Reply with OK.`,
        sim: { type: "rememberMany" as const, entries: pairEntries(batch) },
        checks: [responseNonEmpty()],
      })),
      {
        kind: "prompt",
        label: "capacity-query",
        prompt:
          `Return one line per token, in this order: ${queryLine(pairs)}. ` +
          "Use the form `key: value`.",
        sim: { type: "recallMany", keys: pairs.map((pair) => pair.key) },
        checks: [
          responseNonEmpty(),
          ...pairChecks(pairs, values),
          responseNoUnexpectedNonce("no-fabrication", values, { validity: true }),
        ],
      },
    ];
  },
};
