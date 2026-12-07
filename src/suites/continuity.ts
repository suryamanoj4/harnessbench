import { fileContains, fileExists, responseNonEmpty } from "../grader.js";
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
