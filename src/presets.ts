import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { HarnessManifest } from "./types.js";

const SIMULATED_AGENT = fileURLToPath(new URL("../scripts/simulated-agent.mjs", import.meta.url));

function simulated(id: string, description: string, env: Record<string, string>): HarnessManifest {
  return {
    id,
    description,
    command: [process.execPath, SIMULATED_AGENT],
    promptMode: "stdin",
    env,
    model: "simulated",
    version: "1",
    timeoutMs: 30_000,
  };
}

/**
 * Reference configurations used to validate the benchmark itself. Real
 * harnesses are supplied as JSON manifests; none of these presets is special
 * to the runner.
 */
export const PRESETS: Readonly<Record<string, HarnessManifest>> = {
  sim: simulated("sim-memory", "Simulated harness with durable memory and skills.", {
    HB_SIM_MEMORY: "1",
    HB_SIM_SKILLS: "1",
  }),
  "sim-memory": simulated("sim-memory", "Simulated harness with durable memory and skills.", {
    HB_SIM_MEMORY: "1",
    HB_SIM_SKILLS: "1",
  }),
  "sim-nomemory": simulated("sim-nomemory", "Simulated harness with no durable state (negative control).", {
    HB_SIM_MEMORY: "0",
    HB_SIM_SKILLS: "0",
  }),
  "sim-noskill": simulated("sim-noskill", "Simulated harness with memory but no durable skills.", {
    HB_SIM_MEMORY: "1",
    HB_SIM_SKILLS: "0",
  }),
  "sim-leaky": simulated("sim-leaky", "Simulated harness with global memory that leaks across projects.", {
    HB_SIM_MEMORY: "1",
    HB_SIM_SKILLS: "1",
    HB_SIM_GLOBAL: "1",
  }),
};

function fail(source: string, message: string): never {
  throw new Error(`${source}: ${message}`);
}

export function validateManifest(value: unknown, source: string): HarnessManifest {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    fail(source, "manifest must be a JSON object");
  }
  const record = value as Record<string, unknown>;

  if (typeof record.id !== "string" || record.id.trim().length === 0) fail(source, "\"id\" must be a non-empty string");
  if (!Array.isArray(record.command) || record.command.length === 0 || !record.command.every((part) => typeof part === "string")) {
    fail(source, "\"command\" must be a non-empty array of strings");
  }

  const manifest: HarnessManifest = {
    id: record.id as string,
    command: record.command as string[],
  };

  if (record.description !== undefined) {
    if (typeof record.description !== "string") fail(source, "\"description\" must be a string");
    manifest.description = record.description;
  }
  if (record.promptMode !== undefined) {
    if (record.promptMode !== "stdin" && record.promptMode !== "arg") fail(source, "\"promptMode\" must be \"stdin\" or \"arg\"");
    manifest.promptMode = record.promptMode;
  }
  if (record.env !== undefined) {
    if (typeof record.env !== "object" || record.env === null || Array.isArray(record.env)) fail(source, "\"env\" must be an object");
    const env: Record<string, string> = {};
    for (const [key, entry] of Object.entries(record.env as Record<string, unknown>)) {
      if (typeof entry !== "string") fail(source, `env.${key} must be a string`);
      env[key] = entry;
    }
    manifest.env = env;
  }
  if (record.model !== undefined) {
    if (typeof record.model !== "string") fail(source, "\"model\" must be a string");
    manifest.model = record.model;
  }
  if (record.version !== undefined) {
    if (typeof record.version !== "string") fail(source, "\"version\" must be a string");
    manifest.version = record.version;
  }
  if (record.timeoutMs !== undefined) {
    if (typeof record.timeoutMs !== "number" || !Number.isFinite(record.timeoutMs) || record.timeoutMs <= 0) {
      fail(source, "\"timeoutMs\" must be a positive number");
    }
    manifest.timeoutMs = record.timeoutMs;
  }
  if (record.promptPreamble !== undefined) {
    if (typeof record.promptPreamble !== "string") fail(source, "\"promptPreamble\" must be a string");
    manifest.promptPreamble = record.promptPreamble;
  }
  if (record.usagePattern !== undefined) {
    if (typeof record.usagePattern !== "string") fail(source, "\"usagePattern\" must be a string");
    try {
      new RegExp(record.usagePattern);
    } catch {
      fail(source, "\"usagePattern\" is not a valid regular expression");
    }
    manifest.usagePattern = record.usagePattern;
  }
  if (record.cleanupCommand !== undefined) {
    if (!Array.isArray(record.cleanupCommand) || record.cleanupCommand.length === 0 || !record.cleanupCommand.every((part) => typeof part === "string")) {
      fail(source, "\"cleanupCommand\" must be a non-empty array of strings");
    }
    manifest.cleanupCommand = record.cleanupCommand as string[];
  }
  if (record.cleanupTimeoutMs !== undefined) {
    if (typeof record.cleanupTimeoutMs !== "number" || !Number.isFinite(record.cleanupTimeoutMs) || record.cleanupTimeoutMs <= 0) {
      fail(source, "\"cleanupTimeoutMs\" must be a positive number");
    }
    manifest.cleanupTimeoutMs = record.cleanupTimeoutMs;
  }

  return manifest;
}

export async function loadManifest(spec: string): Promise<HarnessManifest> {
  const preset = PRESETS[spec];
  if (preset) return preset;

  const file = path.resolve(spec);
  let raw: string;
  try {
    raw = await readFile(file, "utf8");
  } catch {
    throw new Error(
      `Unknown config "${spec}". Use a preset (${Object.keys(PRESETS).join(", ")}) or a path to a harness manifest JSON file.`,
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error(`${file}: invalid JSON (${error instanceof Error ? error.message : String(error)})`);
  }
  return validateManifest(parsed, file);
}
