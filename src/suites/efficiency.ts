import { allOf, durationBudget, responseContains, responseNonEmpty, usageBudget } from "../grader.js";
import type { Task, TaskContext } from "../types.js";
import { deployDocument, seedProject } from "./fixtures.js";

const SERVICE = "checkout-api";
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
