import { existsSync } from "node:fs";
import path from "node:path";
import { ADAPTERS, adapterManifest, detectAdapters, getAdapter } from "./harnesses.js";
import { loadManifest, PRESETS } from "./presets.js";
import type { HarnessManifest } from "./types.js";

export const CONFIG_FILENAMES = ["harnessbench.json", ".harnessbench.json", "harnessbench.config.json"] as const;

export interface ResolvedHarness {
  manifest: HarnessManifest;
  /** Human-readable origin, e.g. a file path, preset name, or detected adapter. */
  source: string;
  configFile?: string | undefined;
}

/** Find the nearest HarnessBench config by walking up from `start`. */
export function discoverConfigFile(start: string = process.cwd()): string | null {
  let directory = path.resolve(start);
  for (;;) {
    for (const name of CONFIG_FILENAMES) {
      const candidate = path.join(directory, name);
      if (existsSync(candidate)) return candidate;
    }
    const parent = path.dirname(directory);
    if (parent === directory) return null;
    directory = parent;
  }
}

export interface ResolveOptions {
  config?: string | undefined;
  harness?: string | undefined;
  startDir?: string | undefined;
}

/**
 * Resolve what to run. Explicit `--config` wins, then `--harness`, then a
 * discovered config file, then a supported harness that is the only one
 * installed. There is deliberately no silent fallback to the simulator.
 */
export async function resolveHarness(options: ResolveOptions = {}): Promise<ResolvedHarness> {
  if (options.config && options.harness) {
    throw new Error("Use either --config or --harness, not both.");
  }

  if (options.harness) {
    const adapter = getAdapter(options.harness);
    if (!adapter) {
      throw new Error(
        `Unknown harness "${options.harness}". Known harnesses: ${ADAPTERS.map(
          (adapter) => adapter.id,
        ).join(", ")}. Use --command with init for anything else.`,
      );
    }
    return {
      manifest: adapterManifest(adapter),
      source: `built-in:${adapter.id}`,
    };
  }

  if (options.config) {
    const manifest = await loadManifest(options.config);
    return {
      manifest,
      source: PRESETS[options.config] ? `preset:${options.config}` : path.resolve(options.config),
    };
  }

  const configFile = discoverConfigFile(options.startDir);
  if (configFile) {
    const manifest = await loadManifest(configFile);
    return { manifest, source: configFile, configFile };
  }

  const detected = detectAdapters();
  if (detected.length === 1) {
    const entry = detected[0];
    if (!entry) throw new Error("detection returned an empty result");
    return {
      manifest: adapterManifest(entry.adapter),
      source: `detected:${entry.adapter.id}`,
    };
  }
  if (detected.length > 1) {
    throw new Error(
      `Multiple harnesses detected (${detected.map((entry) => entry.adapter.id).join(", ")}). ` +
        "Choose one with --harness <id>, or run `harnessbench init --harness <id>` to save a config.",
    );
  }
  throw new Error(
    "No harness configured and none of the supported harnesses were found on PATH. " +
      "Run `harnessbench init --harness <id>` or `harnessbench init --command \"<your harness command>\"`.",
  );
}
