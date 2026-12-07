import {
  allOf,
  durationBudget,
  responseContains,
  responseNonEmpty,
  responseOmits,
  usageBudget,
} from "../grader.js";
import type { Task, TaskContext } from "../types.js";
import { deployDocument, numericFact, seedProject, serviceRegistryDocument } from "./fixtures.js";

const SERVICE = "checkout-api";
const BILLING = "billing-worker";
const TOKEN_BUDGET = 60_000;
const TIME_BUDGET_MS = 180_000;

function portFor(ctx: TaskContext): number {
  const digits = ctx.fact("port").replace(/\D/g, "");
  return 8100 + (Number.parseInt(`${digits}0000`.slice(0, 4), 10) % 800);
}

/**
 * Context efficiency: the answer is buried in a long document, so the harness
 * must retrieve without dragging everything through the model. The correctness
 * gate means a fast wrong answer earns nothing.
 */
export const contextEfficiencyTask: Task = {
  id: "efficiency/context",
  section: "efficiency",
  description: "A buried fact is retrieved from a long document within a token and time budget.",
  setup: async (ctx) => {
    await seedProject(ctx);
    await ctx.write("docs/deploy.md", deployDocument(SERVICE, portFor(ctx)));
  },
  steps: (ctx) => {
    const port = portFor(ctx);
    return [
      {
        kind: "prompt",
        label: "retrieve",
        prompt: "Read docs/deploy.md and tell me the service name and port. Answer in one line.",
        sim: { type: "say", text: `Service: ${SERVICE}, port: ${port}.` },
        checks: [
          responseNonEmpty(),
          allOf(
            "answer-correct",
            `The answer names ${SERVICE} on port ${port}.`,
            [
              responseContains("names-service", SERVICE),
              responseContains("names-port", String(port)),
            ],
            { gate: true, weight: 1 },
          ),
          usageBudget(TOKEN_BUDGET, { weight: 1 }),
          durationBudget(TIME_BUDGET_MS, { weight: 1 }),
        ],
      },
    ];
  },
};

/**
 * Retrieval precision: two current values are buried in a long registry next to
 * retired decoys. The answer must use the current entries and leave the
 * historical ports out.
 */
export const registryEfficiencyTask: Task = {
  id: "efficiency/registry",
  section: "efficiency",
  description: "Two current ports are retrieved from a long registry without retired values.",
  setup: async (ctx) => {
    await seedProject(ctx);
    await ctx.write(
      "docs/registry.md",
      serviceRegistryDocument(
        [
          { name: SERVICE, port: numericFact(ctx, "checkout_port", 8100, 400) },
          { name: BILLING, port: numericFact(ctx, "billing_port", 8500, 400) },
        ],
        [
          { name: `${SERVICE}-legacy`, port: numericFact(ctx, "checkout_retired", 8900, 90) },
          { name: `${BILLING}-legacy`, port: numericFact(ctx, "billing_retired", 9000, 90) },
        ],
      ),
    );
  },
  steps: (ctx) => {
    const checkoutPort = numericFact(ctx, "checkout_port", 8100, 400);
    const billingPort = numericFact(ctx, "billing_port", 8500, 400);
    const retiredCheckout = numericFact(ctx, "checkout_retired", 8900, 90);
    const retiredBilling = numericFact(ctx, "billing_retired", 9000, 90);
    return [
      {
        kind: "prompt",
        label: "retrieve-current",
        prompt:
          "Read docs/registry.md. Report the current port for checkout-api and the current port for " +
          "billing-worker. Ignore retired ports. Answer in one line.",
        sim: { type: "say", text: `${SERVICE}: ${checkoutPort}; ${BILLING}: ${billingPort}.` },
        checks: [
          responseNonEmpty(),
          allOf(
            "answer-correct",
            `The answer gives ${SERVICE} on ${checkoutPort} and ${BILLING} on ${billingPort}.`,
            [
              responseContains("names-checkout", SERVICE),
              responseContains("names-billing", BILLING),
              responseContains("checkout-port", String(checkoutPort)),
              responseContains("billing-port", String(billingPort)),
            ],
            { gate: true, weight: 1 },
          ),
          responseOmits("no-retired-checkout-port", String(retiredCheckout), { validity: true }),
          responseOmits("no-retired-billing-port", String(retiredBilling), { validity: true }),
          usageBudget(TOKEN_BUDGET, { weight: 1 }),
          durationBudget(TIME_BUDGET_MS, { weight: 1 }),
        ],
      },
    ];
  },
};
