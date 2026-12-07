import { spawn } from "node:child_process";
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import type { TokenUsage } from "./types.js";

export async function ensureDir(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true });
}

export async function writeFileEnsuring(file: string, content: string): Promise<void> {
  await ensureDir(path.dirname(file));
  await writeFile(file, content, "utf8");
}

export async function readFileOrNull(file: string): Promise<string | null> {
  try {
    return await readFile(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export async function pathExists(target: string): Promise<boolean> {
  try {
    await access(target, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}\n… (${text.length - max} chars omitted)`;
}

// ---------------------------------------------------------------------------
// Deterministic randomness and nonce facts
// ---------------------------------------------------------------------------

export function hashSeed(input: string): number {
  let hash = 2166136261 >>> 0;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NONCE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function randomChunk(rng: () => number, length: number): string {
  let out = "";
  for (let index = 0; index < length; index += 1) {
    out += NONCE_ALPHABET.charAt(Math.floor(rng() * NONCE_ALPHABET.length));
  }
  return out;
}

/** Unguessable, nonce-shaped fact value such as "QX-7391-LM". */
export function makeNonce(rng: () => number): string {
  return `${randomChunk(rng, 2)}-${randomChunk(rng, 4)}-${randomChunk(rng, 2)}`;
}

// ---------------------------------------------------------------------------
// Process execution
// ---------------------------------------------------------------------------

export interface ProcessOptions {
  cwd: string;
  env: NodeJS.ProcessEnv;
  stdin?: string | undefined;
  timeoutMs: number;
}

export interface ProcessResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  timedOut: boolean;
  durationMs: number;
}

export function runProcess(command: string, args: string[], options: ProcessOptions): Promise<ProcessResult> {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env,
      stdio: ["pipe", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let settled = false;

    const finish = (exitCode: number | null): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        stdout,
        stderr,
        exitCode,
        timedOut,
        durationMs: Date.now() - started,
      });
    };

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, options.timeoutMs);

    child.stdout?.setEncoding("utf8");
    child.stderr?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr?.on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", (error) => {
      stderr += `\n${error.message}`;
      finish(null);
    });
    child.on("close", (code) => {
      finish(code);
    });

    // A harness may exit before consuming stdin. EPIPE is expected then; other
    // stdin failures are recorded but should not crash the runner.
    child.stdin?.on("error", (error: NodeJS.ErrnoException) => {
      if (error.code !== "EPIPE") stderr += `\nstdin: ${error.message}`;
    });
    child.stdin?.end(options.stdin ?? "");
  });
}

// ---------------------------------------------------------------------------
// Token accounting
// ---------------------------------------------------------------------------

export function estimateTokens(chars: number): number {
  return Math.max(1, Math.ceil(chars / 4));
}

interface UsageGroups {
  input?: string;
  output?: string;
  cacheRead?: string;
  total?: string;
}

function toNumber(value: string | undefined): number {
  if (!value) return 0;
  const parsed = Number.parseInt(value.replaceAll(/[_,]/g, ""), 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function parseUsage(
  output: string,
  pattern: string | undefined,
  inputChars: number,
  outputChars: number,
): TokenUsage {
  if (pattern) {
    try {
      const regex = new RegExp(pattern, "g");
      let last: RegExpExecArray | null = null;
      for (let match = regex.exec(output); match; match = regex.exec(output)) {
        last = match;
      }
      if (last) {
        const groups = last.groups as UsageGroups | undefined;
        const input = toNumber(groups?.input);
        const out = toNumber(groups?.output);
        const cacheRead = toNumber(groups?.cacheRead);
        const total = toNumber(groups?.total) || input + out + cacheRead;
        if (total > 0) {
          return { input, output: out, cacheRead, total, estimated: false };
        }
      }
    } catch {
      // Fall through to estimation; an invalid pattern must not abort a run.
    }
  }
  const estimatedInput = estimateTokens(inputChars);
  const estimatedOutput = estimateTokens(outputChars);
  return {
    input: estimatedInput,
    output: estimatedOutput,
    cacheRead: 0,
    total: estimatedInput + estimatedOutput,
    estimated: true,
  };
}
