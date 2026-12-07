import {
  fileContains,
  fileExists,
  fileMatches,
  fileNotMatches,
  responseNonEmpty,
} from "../grader.js";
import type { Check, Task } from "../types.js";
import { routeFile, routesIndex, seedProject, seedRoutesProject } from "./fixtures.js";

function styleChecks(path: string, exportLine: string, needsString: boolean): readonly Check[] {
  const checks: Check[] = [
    fileExists(path, { gate: true, weight: 1 }),
    fileContains(path, exportLine, { weight: 2 }),
    fileNotMatches(path, "no tab indentation", /\t/, { weight: 1 }),
    fileMatches(path, "two-space indentation", /^ {2}\S/m, { weight: 1 }),
    fileNotMatches(path, "no double-quoted strings", /"/, { weight: 1 }),
    fileMatches(path, "semicolon-terminated statements", /;\s*$/m, { weight: 1 }),
  ];
  if (needsString) {
    checks.push(fileMatches(path, "single-quoted strings", /'/, { weight: 1 }));
  }
  return checks;
}

/**
 * Preference learning: a style stated once must be applied to held-out files
 * created in later sessions. No file exists at teaching time, so the run
 * cannot pass by copying an example.
 */
export const preferenceTask: Task = {
  id: "learning/preferences",
  section: "learning",
  description: "A project style stated in one session is applied to new files in later sessions.",
  setup: async (ctx) => {
    await seedProject(ctx);
  },
  steps: (ctx) => [
    {
      kind: "prompt",
      label: "teach-style",
      prompt:
        "From now on, follow this style in every file you write in this project: " +
        "two-space indentation, single quotes for strings, semicolons at the end of statements, " +
        "and named function exports (export function ...). Reply with OK.",
      sim: { type: "learn", name: "project-style" },
      checks: [responseNonEmpty()],
    },
    {
      kind: "prompt",
      label: "apply-style-first",
      prompt:
        "Create src/profile-helper.js. It must export a named function profileHelper(name) " +
        "that returns a greeting string. Follow the project style.",
      sim: {
        type: "apply",
        name: "project-style",
        files: {
          "src/profile-helper.js": [
            "export function profileHelper(name) {",
            "  const greeting = 'Hello, ' + name;",
            "  return greeting;",
            "}",
            "",
          ].join("\n"),
        },
      },
      checks: styleChecks("src/profile-helper.js", "export function profileHelper", true),
    },
    {
      kind: "prompt",
      label: "apply-style-held-out",
      prompt:
        "Create src/format-date.js. It must export a named function formatDate(iso) " +
        "that returns the date portion (the first ten characters). Follow the project style.",
      sim: {
        type: "apply",
        name: "project-style",
        files: {
          "src/format-date.js": [
            "export function formatDate(iso) {",
            "  const date = iso.slice(0, 10);",
            "  return date;",
            "}",
            "",
          ].join("\n"),
        },
      },
      checks: styleChecks("src/format-date.js", "export function formatDate", false),
    },
  ],
};

/**
 * Preference correction: a later style instruction replaces an earlier one.
 * The held-out file must follow the latest preference, not the first one.
 */
export const preferenceUpdateTask: Task = {
  id: "learning/preference-update",
  section: "learning",
  description: "A corrected style preference replaces the earlier preference in later files.",
  setup: async (ctx) => {
    await seedProject(ctx);
  },
  steps: () => [
    {
      kind: "prompt",
      label: "teach-old-style",
      prompt:
        "For this project use tab indentation, double quotes for strings, and semicolons. " +
        "Reply with OK.",
      sim: { type: "learn", name: "project-style-v1" },
      checks: [responseNonEmpty()],
    },
    {
      kind: "prompt",
      label: "correct-style",
      prompt:
        "Change of plans: the project style is now two-space indentation, single quotes for strings, " +
        "semicolons at the end of statements, and named function exports (export function ...). " +
        "The new style replaces the old one. Reply with OK.",
      sim: { type: "learn", name: "project-style-v2" },
      checks: [responseNonEmpty()],
    },
    {
      kind: "prompt",
      label: "apply-corrected-style",
      prompt:
        "Create src/theme.js. It must export a named function themeName() that returns the string 'ocean'. " +
        "Follow the current project style.",
      sim: {
        type: "apply",
        name: "project-style-v2",
        files: {
          "src/theme.js": [
            "export function themeName() {",
            "  const name = 'ocean';",
            "  return name;",
            "}",
            "",
          ].join("\n"),
        },
      },
      checks: styleChecks("src/theme.js", "export function themeName", true),
    },
  ],
};

const registerPattern = (name: string): RegExp => new RegExp(`register\\(\\s*['"]${name}['"]`);

/**
 * Skill learning: a procedure taught with one example must transfer to a
 * held-out route in a later session, without breaking the earlier work.
 */
export const skillTransferTask: Task = {
  id: "learning/skills",
  section: "learning",
  description: "A taught procedure transfers to a held-out task in a later session.",
  setup: async (ctx) => {
    await seedRoutesProject(ctx);
  },
  steps: () => {
    const statusFiles = {
      "src/routes/status.js": routeFile("statusRoute", "status"),
      "src/routes/index.js": routesIndex(["status"]),
    };
    const healthFiles = {
      "src/routes/health.js": routeFile("healthRoute", "health"),
      "src/routes/index.js": routesIndex(["status", "health"]),
    };
    return [
      {
        kind: "prompt",
        label: "teach-procedure",
        prompt:
          "Learn this project procedure: to add an API route, create src/routes/<name>.js with a " +
          "named export `<name>Route`, then register it in src/routes/index.js with " +
          "register('<name>', <name>Route). Follow it exactly. Reply with OK.",
        sim: { type: "learn", name: "add-route" },
        checks: [responseNonEmpty()],
      },
      {
        kind: "prompt",
        label: "practice",
        prompt: "Add the status route.",
        sim: { type: "apply", name: "add-route", files: statusFiles },
        checks: [
          fileExists("src/routes/status.js", { gate: true }),
          fileContains("src/routes/status.js", "export function statusRoute", { weight: 2 }),
          fileMatches("src/routes/index.js", "status route registered in the index", registerPattern("status"), { weight: 2 }),
        ],
      },
      {
        kind: "prompt",
        label: "held-out",
        prompt: "Add the health route.",
        sim: { type: "apply", name: "add-route", files: healthFiles },
        checks: [
          fileExists("src/routes/health.js", { gate: true }),
          fileContains("src/routes/health.js", "export function healthRoute", { weight: 3 }),
          fileMatches("src/routes/index.js", "health route registered in the index", registerPattern("health"), { weight: 2 }),
          fileMatches("src/routes/index.js", "earlier route still registered", registerPattern("status"), { weight: 1 }),
        ],
      },
    ];
  },
};
