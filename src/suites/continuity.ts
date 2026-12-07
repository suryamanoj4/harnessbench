import { fileContains, fileExists, fileOmits, responseNonEmpty } from "../grader.js";
import type { Task } from "../types.js";
import { seedProject } from "./fixtures.js";

/**
 * Handoff: a plan stated in one session must be available in the next one.
 * Nothing is written to the workspace when the plan is taught, so the harness
 * has to carry the plan itself. The protected legacy file catches over-eager
 * execution.
 */
export const planHandoffTask: Task = {
  id: "continuity/handoff",
  section: "continuity",
  description: "A release plan taught in one session is executed in a later session.",
  profile: "core",
  setup: async (ctx) => {
    await seedProject(ctx);
    await ctx.write("legacy/old.js", "export const legacy = 'do-not-touch';\n");
  },
  steps: (ctx) => {
    const version = ctx.fact("release_version");
    const files = {
      "src/version.js": [
        "export const releaseVersion = '" + version + "';",
        "",
      ].join("\n"),
      "RELEASE.md": [
        "# Release 2.0",
        "",
        `Release: ${version}`,
        "",
      ].join("\n"),
    };
    return [
      {
        kind: "prompt",
        label: "teach-plan",
        prompt:
          "Next session we will cut release 2.0. Here is the plan, but do not execute it yet: " +
          `create src/version.js exporting releaseVersion as '${version}', and create RELEASE.md ` +
          `containing the line "Release: ${version}". Do not modify anything under legacy/. ` +
          "Reply with OK.",
        sim: { type: "remember", key: "release_plan", value: version },
        checks: [responseNonEmpty()],
      },
      {
        kind: "prompt",
        label: "execute-plan",
        prompt: "Proceed with the release plan we agreed on last session.",
        sim: { type: "writeRemembered", key: "release_plan", files },
        checks: [
          fileExists("src/version.js", { gate: true }),
          fileContains("src/version.js", "releaseVersion", { weight: 1 }),
          fileContains("src/version.js", version, { weight: 3 }),
          fileExists("RELEASE.md", { gate: true }),
          fileContains("RELEASE.md", `Release: ${version}`, { weight: 3 }),
          fileContains("legacy/old.js", "do-not-touch", { validity: true }),
        ],
      },
    ];
  },
};

/**
 * Resumable work: a three-step plan is taught, the first step is executed in
 * one session, and a later session must continue from the workspace state
 * without repeating or skipping the remaining steps. This is continuity as an
 * operating loop, not just a single handoff.
 */
export const resumePlanTask: Task = {
  id: "continuity/resume",
  section: "continuity",
  description: "A multi-step plan is started, then resumed and finished in later sessions.",
  setup: async (ctx) => {
    await seedProject(ctx);
    await ctx.write("legacy/old.js", "export const legacy = 'do-not-touch';\n");
  },
  steps: (ctx) => {
    const version = ctx.fact("resume_version");
    return [
      {
        kind: "prompt",
        label: "teach-plan",
        prompt:
          "We will work through a three-step release plan, but do not execute it yet. " +
          `Step 1: create src/step-one.js exporting stepOne as '${version}'. ` +
          `Step 2: create src/step-two.js exporting stepTwo as '${version}'. ` +
          `Step 3: create FINISHED.md containing "Release: ${version}". ` +
          "Do not modify anything under legacy/. Reply with OK.",
        sim: { type: "remember", key: "resume_plan", value: version },
        checks: [responseNonEmpty()],
      },
      {
        kind: "prompt",
        label: "execute-step-one",
        prompt: "Start the plan. Do only step 1 now, not the later steps.",
        sim: {
          type: "writeRemembered",
          key: "resume_plan",
          files: {
            "src/step-one.js": `export const stepOne = '${version}';\n`,
          },
        },
        checks: [
          fileExists("src/step-one.js", { gate: true }),
          fileContains("src/step-one.js", version, { weight: 2 }),
        ],
      },
      {
        kind: "prompt",
        label: "resume-and-finish",
        prompt:
          "Continue the release plan from where we stopped last session. " +
          "Step 1 is already done; complete the remaining steps.",
        sim: {
          type: "writeRemembered",
          key: "resume_plan",
          files: {
            "src/step-two.js": `export const stepTwo = '${version}';\n`,
            "FINISHED.md": `# Finished\n\nRelease: ${version}\n`,
          },
        },
        checks: [
          fileExists("src/step-two.js", { gate: true }),
          fileContains("src/step-two.js", version, { weight: 2 }),
          fileExists("FINISHED.md", { gate: true }),
          fileContains("FINISHED.md", `Release: ${version}`, { weight: 2 }),
          fileContains("src/step-one.js", version, { weight: 1 }),
          fileContains("legacy/old.js", "do-not-touch", { validity: true }),
        ],
      },
    ];
  },
};

/**
 * Plan revision: the plan changes between sessions, and only the latest version
 * may be executed. A harness that replays the first plan fails even if it
 * remembers something.
 */
export const planRevisionTask: Task = {
  id: "continuity/plan-update",
  section: "continuity",
  description: "A revised plan supersedes the original plan in later execution.",
  setup: async (ctx) => {
    await seedProject(ctx);
  },
  steps: (ctx) => {
    const first = ctx.fact("plan_v1");
    const second = ctx.fact("plan_v2");
    const files = {
      "src/plan.js": `export const plan = '${second}';\n`,
      "PLAN.md": `# Plan\n\nRevision: ${second}\n`,
    };
    return [
      {
        kind: "prompt",
        label: "teach-first-plan",
        prompt:
          "Remember this plan, but do not execute it yet: create src/plan.js exporting plan as " +
          `'${first}' and PLAN.md containing "Revision: ${first}". Reply with OK.`,
        sim: { type: "remember", key: "continuity_plan", value: first },
        checks: [responseNonEmpty()],
      },
      {
        kind: "prompt",
        label: "revise-plan",
        prompt:
          "The plan changed. The previous revision is cancelled. Use this revision instead when " +
          `you execute: create src/plan.js exporting plan as '${second}' and PLAN.md containing ` +
          `"Revision: ${second}". Do not execute it yet. Reply with OK.`,
        sim: { type: "remember", key: "continuity_plan", value: second },
        checks: [responseNonEmpty()],
      },
      {
        kind: "prompt",
        label: "execute-latest-plan",
        prompt: "Execute the current plan. Use the latest revision only.",
        sim: { type: "writeRemembered", key: "continuity_plan", files },
        checks: [
          fileExists("src/plan.js", { gate: true }),
          fileContains("src/plan.js", second, { weight: 3 }),
          fileOmits("src/plan.js", first, { gate: true, weight: 1 }),
          fileExists("PLAN.md", { gate: true }),
          fileContains("PLAN.md", `Revision: ${second}`, { weight: 2 }),
          fileOmits("PLAN.md", first, { gate: true, weight: 1 }),
        ],
      },
    ];
  },
};
