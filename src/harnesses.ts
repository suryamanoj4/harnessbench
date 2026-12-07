import { accessSync, constants, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { HarnessManifest } from "./types.js";

const OPENCODE_CLEANUP = fileURLToPath(
  new URL("../scripts/cleanup-opencode-sessions.mjs", import.meta.url),
);

/** A supported way to run a real harness non-interactively. */
export interface HarnessAdapter {
  id: string;
  aliases?: readonly string[];
  description: string;
  homepage: string;
  command: readonly string[];
  promptMode: "stdin" | "arg";
  timeoutMs: number;
  cleanupCommand?: readonly string[] | undefined;
  cleanupTimeoutMs?: number | undefined;
}

/**
 * Known non-interactive invocations. These are conveniences, not the only way
 * to use HarnessBench: any command can be described with `init --command`.
 * The flags are intentionally the least-permissive ones that still let the
 * harness edit files in the isolated workspace.
 */
export const ADAPTERS: readonly HarnessAdapter[] = [
  {
    id: "opencode",
    description: "OpenCode",
    homepage: "https://opencode.ai",
    command: ["opencode", "run", "--auto"],
    promptMode: "arg",
    timeoutMs: 600_000,
    cleanupCommand: [process.execPath, OPENCODE_CLEANUP],
    cleanupTimeoutMs: 120_000,
  },
  {
    id: "claude-code",
    aliases: ["claude"],
    description: "Claude Code",
    homepage: "https://code.claude.com",
    command: ["claude", "-p", "--permission-mode", "acceptEdits"],
    promptMode: "arg",
    timeoutMs: 600_000,
  },
  {
    id: "codex",
    aliases: ["codex-cli"],
    description: "OpenAI Codex CLI",
    homepage: "https://github.com/openai/codex",
    command: ["codex", "exec", "--skip-git-repo-check", "--sandbox", "workspace-write"],
    promptMode: "arg",
    timeoutMs: 600_000,
  },
  {
    id: "gemini",
    aliases: ["gemini-cli"],
    description: "Gemini CLI",
    homepage: "https://github.com/google-gemini/gemini-cli",
    command: ["gemini", "--approval-mode", "auto_edit", "--skip-trust", "-p"],
    promptMode: "arg",
    timeoutMs: 600_000,
  },
];

export function getAdapter(id: string): HarnessAdapter | undefined {
  const normalised = id.trim().toLowerCase();
  return ADAPTERS.find(
    (adapter) => adapter.id === normalised || adapter.aliases?.includes(normalised),
  );
}

export function adapterManifest(
  adapter: HarnessAdapter,
  overrides: Partial<Pick<HarnessManifest, "id" | "description" | "timeoutMs">> = {},
): HarnessManifest {
  return {
    id: overrides.id ?? adapter.id,
    description: overrides.description ?? adapter.description,
    command: [...adapter.command],
    promptMode: adapter.promptMode,
    timeoutMs: overrides.timeoutMs ?? adapter.timeoutMs,
    cleanupCommand: adapter.cleanupCommand ? [...adapter.cleanupCommand] : undefined,
    cleanupTimeoutMs: adapter.cleanupTimeoutMs,
  };
}

function isExecutableFile(candidate: string): boolean {
  try {
    if (!statSync(candidate).isFile()) return false;
    accessSync(candidate, process.platform === "win32" ? constants.F_OK : constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Resolve an executable the same way a shell would, without invoking a shell.
 * Returns the absolute path when found, otherwise null.
 */
export function findExecutable(binary: string): string | null {
  if (binary.length === 0) return null;
  if (binary.includes("/") || binary.includes("\\") || path.isAbsolute(binary)) {
    const candidate = path.resolve(binary);
    return isExecutableFile(candidate) ? candidate : null;
  }

  const extensions =
    process.platform === "win32"
      ? (process.env.PATHEXT ?? ".EXE;.CMD;.BAT;.COM").split(";").filter(Boolean)
      : [""];
  for (const directory of (process.env.PATH ?? "").split(path.delimiter)) {
    if (directory.length === 0) continue;
    for (const extension of extensions) {
      const candidate = path.join(directory, `${binary}${extension}`);
      if (isExecutableFile(candidate)) return candidate;
    }
  }
  return null;
}

export interface DetectedAdapter {
  adapter: HarnessAdapter;
  executable: string;
}

/** Supported adapters whose command is installed on PATH. */
export function detectAdapters(): DetectedAdapter[] {
  const detected: DetectedAdapter[] = [];
  for (const adapter of ADAPTERS) {
    const binary = adapter.command[0];
    if (!binary) continue;
    const executable = findExecutable(binary);
    if (executable) detected.push({ adapter, executable });
  }
  return detected;
}
