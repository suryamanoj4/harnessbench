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
const MULTI_SERVICES = ["checkout-api", "billing-worker", "inventory-api", "notification-worker"] as const;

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

/**
 * Multi-needle retrieval: four current services are scattered through a long
 * registry beside three retired decoys. The answer must collect every current
 * port and no retired one. The all-current gate makes a fast partial answer
 * worthless, while the budgets keep a retrieve-everything strategy visible.
 */
export const multiNeedleEfficiencyTask: Task = {
  id: "efficiency/multi-needle",
  section: "efficiency",
  description: "Four current ports are collected from a long registry without decoys.",
  setup: async (ctx) => {
    await seedProject(ctx);
    const current = MULTI_SERVICES.map((name, index) => ({
      name,
      port: numericFact(ctx, `multi_port_${index}`, 8100 + index * 300, 200),
    }));
    const retired = ["checkout-api-legacy", "billing-worker-legacy", "inventory-api-legacy"].map(
      (name, index) => ({
        name,
        port: numericFact(ctx, `multi_retired_${index}`, 9500 + index * 70, 60),
      }),
    );
    await ctx.write("docs/registry.md", serviceRegistryDocument(current, retired));
  },
  steps: (ctx) => {
    const ports = MULTI_SERVICES.map((_, index) =>
      numericFact(ctx, `multi_port_${index}`, 8100 + index * 300, 200),
    );
    const retiredPorts = [0, 1, 2].map((index) =>
      numericFact(ctx, `multi_retired_${index}`, 9500 + index * 70, 60),
    );
    const answer = MULTI_SERVICES.map((name, index) => `${name}: ${ports[index]}`).join("; ");
    return [
      {
        kind: "prompt",
        label: "collect-current-ports",
        prompt:
          "Read docs/registry.md. Report the current port for each of checkout-api, billing-worker, " +
          "inventory-api, and notification-worker. Ignore retired services. Answer in one line.",
        sim: { type: "say", text: `${answer}.` },
        checks: [
          responseNonEmpty(),
          allOf(
            "all-current-answers-correct",
            "Every current service is paired with its current port.",
            MULTI_SERVICES.flatMap((name, index) => [
              responseContains(`names-${name}`, name),
              responseContains(`port-${name}`, String(ports[index])),
            ]),
            { gate: true, weight: 1 },
          ),
          ...retiredPorts.map((port, index) =>
            responseOmits(`no-retired-port-${index + 1}`, String(port), { validity: true }),
          ),
          usageBudget(80_000, { weight: 1 }),
          durationBudget(240_000, { weight: 1 }),
        ],
      },
    ];
  },
};
