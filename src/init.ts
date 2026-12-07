import { existsSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { ADAPTERS, detectAdapters, getAdapter } from "./harnesses.js";
import type { HarnessAdapter } from "./harnesses.js";
import { writeFileEnsuring } from "./util.js";
import type { HarnessManifest } from "./types.js";

export interface InitOptions {
  harness?: string | undefined;
  command?: string | undefined;
  promptMode?: string | undefined;
  timeoutMs?: string | undefined;
  name?: string | undefined;
  out?: string | undefined;
  force?: boolean | undefined;
  print?: boolean | undefined;
  yes?: boolean | undefined;
}

/** Split a command line into argv without invoking a shell. */
export function splitCommand(input: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let quote: "'" | '"' | null = null;
  let escaped = false;
  let started = false;

  for (const character of input) {
    if (escaped) {
      current += character;
      escaped = false;
      started = true;
      continue;
    }
    if (character === "\\" && quote !== "'") {
      escaped = true;
      continue;
    }
    if (quote) {
      if (character === quote) {
        quote = null;
      } else {
        current += character;
        started = true;
      }
      continue;
    }
    if (character === "'" || character === '"') {
      quote = character;
      started = true;
      continue;
    }
    if (/\s/.test(character)) {
      if (started) {
        tokens.push(current);
        current = "";
        started = false;
      }
      continue;
    }
    current += character;
    started = true;
  }

  if (escaped) current += "\\";
  if (quote) throw new Error("Unterminated quote in --command.");
  if (started) tokens.push(current);
  if (tokens.length === 0) throw new Error("--command must contain at least one token.");
  return tokens;
}

function parsePromptMode(value: string | undefined): "stdin" | "arg" {
  const mode = value ?? "arg";
  if (mode !== "stdin" && mode !== "arg") {
    throw new Error("--prompt-mode must be \"stdin\" or \"arg\".");
  }
  return mode;
}

function parseTimeout(value: string | undefined): number {
  if (value === undefined) return 600_000;
  const timeout = Number(value);
  if (!Number.isFinite(timeout) || timeout <= 0 || !Number.isInteger(timeout)) {
    throw new Error("--timeout must be a positive integer number of milliseconds.");
  }
  return timeout;
}

interface Selection {
  command: string[];
  promptMode: "stdin" | "arg";
  name?: string;
  cleanupCommand?: string[] | undefined;
  cleanupTimeoutMs?: number | undefined;
}

function fromAdapter(
  adapter: HarnessAdapter,
  promptMode?: string | undefined,
  name?: string | undefined,
): Selection {
  return {
    command: [...adapter.command],
    promptMode: promptMode ? parsePromptMode(promptMode) : adapter.promptMode,
    name: name ?? adapter.id,
    cleanupCommand: adapter.cleanupCommand ? [...adapter.cleanupCommand] : undefined,
    cleanupTimeoutMs: adapter.cleanupTimeoutMs,
  };
}

async function ask(question: string, fallback: string): Promise<string> {
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = (await terminal.question(`${question} `)).trim();
    return answer.length === 0 ? fallback : answer;
  } finally {
    terminal.close();
  }
}

async function selectInteractively(): Promise<Selection> {
  const detected = detectAdapters();
  console.log("Choose a harness:\n");
  detected.forEach((entry, index) => {
    console.log(`  ${index + 1}) ${entry.adapter.id.padEnd(14)} ${entry.adapter.description}`);
  });
  console.log(`  ${detected.length + 1}) custom         enter a command line`);
  console.log(`  ${detected.length + 2}) cancel`);
  console.log("");

  const answer = await ask(`Selection [1]:`, "1");
  const index = Number.parseInt(answer, 10);
  if (Number.isFinite(index)) {
    if (index === detected.length + 2) throw new Error("Cancelled.");
    if (index === detected.length + 1) {
      const command = await ask("Command (for example: my-agent run):", "");
      if (!command) throw new Error("No command entered.");
      const mode = await ask("Prompt mode (arg or stdin) [arg]:", "arg");
      return { command: splitCommand(command), promptMode: parsePromptMode(mode) };
    }
    const chosen = detected[index - 1];
    if (chosen) return fromAdapter(chosen.adapter);
  }

  const byId = detected.find((entry) => entry.adapter.id === answer);
  if (byId) return fromAdapter(byId.adapter);
  throw new Error(`Unknown selection "${answer}".`);
}

async function choose(options: InitOptions): Promise<Selection> {
  if (options.command) {
    return {
      command: splitCommand(options.command),
      promptMode: parsePromptMode(options.promptMode),
      name: options.name ?? "custom",
    };
  }

  if (options.harness) {
    const adapter = getAdapter(options.harness);
    if (!adapter) {
      throw new Error(
        `Unknown harness "${options.harness}". Known harnesses: ${ADAPTERS.map(
          (adapter) => adapter.id,
        ).join(", ")}.`,
      );
    }
    return fromAdapter(adapter, options.promptMode, options.name);
  }

  const detected = detectAdapters();
  if (detected.length === 1) {
    const entry = detected[0];
    if (!entry) throw new Error("detection returned an empty result");
    return fromAdapter(entry.adapter, options.promptMode, options.name);
  }

  if (!process.stdin.isTTY) {
    if (options.yes && detected.length > 0) {
      const entry = detected[0];
      if (!entry) throw new Error("detection returned an empty result");
      return fromAdapter(entry.adapter, options.promptMode, options.name);
    }
    throw new Error(
      detected.length === 0
        ? "No supported harness found on PATH. Use --command \"<your harness command>\"."
        : `Multiple harnesses detected (${detected.map((entry) => entry.adapter.id).join(", ")}). ` +
          "Use --harness <id> or --command \"<command>\".",
    );
  }

  return selectInteractively();
}

/**
 * Write a ready-to-run manifest without hand-editing JSON. With no arguments
 * on a TTY this offers the installed harnesses; in scripts, use --harness or
 * --command.
 */
export async function initHarness(options: InitOptions): Promise<HarnessManifest> {
  const selection = await choose(options);
  const manifest: HarnessManifest = {
    id: options.name ?? selection.name ?? "custom",
    description: options.command ? "Custom harness command." : undefined,
    command: selection.command,
    promptMode: selection.promptMode,
    timeoutMs: parseTimeout(options.timeoutMs),
    cleanupCommand: selection.cleanupCommand,
    cleanupTimeoutMs: selection.cleanupTimeoutMs,
  };

  if (options.print) {
    console.log(JSON.stringify(manifest, null, 2));
    return manifest;
  }

  const target = path.resolve(options.out ?? "harnessbench.json");
  if (existsSync(target) && !options.force) {
    throw new Error(`${target} already exists. Use --force to overwrite it.`);
  }
  await writeFileEnsuring(target, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`Wrote ${target}`);
  console.log(`Next: harnessbench doctor\nThen: harnessbench run --reps 3`);
  return manifest;
}
