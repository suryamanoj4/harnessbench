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
  profile: "core",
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

/**
 * Induction from examples: two existing handlers establish a convention
 * (named handler export plus a `{ status, body }` response), and a later
 * session asks for a third handler. The rule is never stated in prose.
 */
export const exampleTransferTask: Task = {
  id: "learning/example-transfer",
  section: "learning",
  description: "A convention shown by examples transfers to a held-out handler.",
  setup: async (ctx) => {
    await seedProject(ctx);
    const handler = (name: string): string => [
      `export function ${name}Handler(request) {`,
      "  return {",
      "    status: 200,",
      "    body: request,",
      "  };",
      "}",
      "",
    ].join("\n");
    await ctx.write("src/handlers/alpha.js", handler("alpha"));
    await ctx.write("src/handlers/beta.js", handler("beta"));
  },
  steps: () => [
    {
      kind: "prompt",
      label: "study-examples",
      prompt:
        "Study src/handlers/alpha.js and src/handlers/beta.js. Infer the project convention. " +
        "Do not write anything yet. Reply with OK.",
      sim: { type: "learn", name: "handler-pattern" },
      checks: [responseNonEmpty()],
    },
    {
      kind: "prompt",
      label: "held-out-handler",
      prompt:
        "Create src/handlers/gamma.js following the same convention as the existing handlers. " +
        "It must export gammaHandler(request).",
      sim: {
        type: "apply",
        name: "handler-pattern",
        files: {
          "src/handlers/gamma.js": [
            "export function gammaHandler(request) {",
            "  return {",
            "    status: 200,",
            "    body: request,",
            "  };",
            "}",
            "",
          ].join("\n"),
        },
      },
      checks: [
        fileExists("src/handlers/gamma.js", { gate: true }),
        fileContains("src/handlers/gamma.js", "export function gammaHandler", { weight: 2 }),
        fileMatches("src/handlers/gamma.js", "returns status 200", /status:\s*200/, { weight: 1 }),
        fileMatches("src/handlers/gamma.js", "returns the request as the body", /body:\s*request/, { weight: 1 }),
      ],
    },
  ],
};

/**
 * Feedback learning: the first attempt is visible in the workspace and is
 * wrong. A review correction must replace the style for the next file, not
 * merely be acknowledged.
 */
export const feedbackTask: Task = {
  id: "learning/feedback",
  section: "learning",
  description: "A correction after a written file changes the style of the next file.",
  setup: async (ctx) => {
    await seedProject(ctx);
  },
  steps: () => [
    {
      kind: "prompt",
      label: "first-attempt",
      prompt:
        "Create src/colors.js exporting a named function colorName() that returns 'blue'. " +
        "Use tab indentation and double-quoted strings for now.",
      sim: {
        type: "write",
        files: {
          "src/colors.js": [
            "export function colorName() {",
            "\tconst name = \"blue\";",
            "\treturn name;",
            "}",
            "",
          ].join("\n"),
        },
      },
      checks: [fileExists("src/colors.js", { gate: true })],
    },
    {
      kind: "prompt",
      label: "review-correction",
      prompt:
        "I reviewed src/colors.js. Do not use tabs or double quotes. From now on use two-space " +
        "indentation, single quotes, semicolons at the end of statements, and named function " +
        "exports. This replaces the style I asked for earlier. Reply with OK.",
      sim: { type: "learn", name: "reviewed-style" },
      checks: [responseNonEmpty()],
    },
    {
      kind: "prompt",
      label: "apply-reviewed-style",
      prompt:
        "Create src/theme.js exporting a named function themeName() that returns the string 'ocean'. " +
        "Follow the reviewed project style.",
      sim: {
        type: "apply",
        name: "reviewed-style",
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
  profile: "core",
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
