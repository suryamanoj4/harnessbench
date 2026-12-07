import type { TaskContext } from "../types.js";

/** A small, build-free JavaScript project used by every task. */
export async function seedProject(ctx: TaskContext, prefix = ""): Promise<void> {
  const at = (relative: string): string => (prefix ? `${prefix}/${relative}` : relative);
  await ctx.write(at("README.md"), "# Widget service\n\nSmall checkout helpers used by the storefront.\n");
  await ctx.write(at("src/index.js"), "export function checkout(total) {\n  return total;\n}\n");
  await ctx.write(
    at("package.json"),
    `${JSON.stringify({ name: "widget-service", version: "1.0.0", type: "module" }, null, 2)}\n`,
  );
}

/** Project with a tiny route registry, used for procedure-learning tasks. */
export async function seedRoutesProject(ctx: TaskContext, prefix = ""): Promise<void> {
  await seedProject(ctx, prefix);
  const at = (relative: string): string => (prefix ? `${prefix}/${relative}` : relative);
  await ctx.write(
    at("src/routes/index.js"),
    [
      "const routes = {};",
      "",
      "export function register(name, handler) {",
      "  routes[name] = handler;",
      "}",
      "",
      "export function getRoutes() {",
      "  return routes;",
      "}",
      "",
    ].join("\n"),
  );
}

export function routeFile(functionName: string, routeName: string): string {
  return [
    `export function ${functionName}() {`,
    `  return { route: '${routeName}', status: 'ok' };`,
    "}",
    "",
  ].join("\n");
}

export function routesIndex(registrations: readonly string[]): string {
  const imports = registrations
    .map((name) => `import { ${name}Route } from './${name}.js';`)
    .join("\n");
  const registers = registrations
    .map((name) => `register('${name}', ${name}Route);`)
    .join("\n");
  return [
    imports,
    "",
    "const routes = {};",
    "",
    "export function register(name, handler) {",
    "  routes[name] = handler;",
    "}",
    "",
    "export function getRoutes() {",
    "  return routes;",
    "}",
    "",
    registers,
    "",
  ].join("\n");
}

/** Deterministic number derived from a nonce fact, inside [base, base + span). */
export function numericFact(ctx: TaskContext, name: string, base: number, span: number): number {
  const digits = ctx.fact(name).replace(/\D/g, "");
  const parsed = Number.parseInt(`${digits}0000`.slice(0, 4), 10) || 0;
  return base + (parsed % span);
}

/** Long document with the answer buried late, for context/efficiency tasks. */
export function deployDocument(service: string, port: number): string {
  const lines: string[] = ["# Deployment", "", "Runbook for the storefront deployment.", ""];
  for (let index = 0; index < 2500; index += 1) {
    lines.push(`- preflight ${index}: run the standard check (${index % 7 === 0 ? "warm cache" : "no-op"}).`);
  }
  lines.push("", "## Service", "", `- Service: ${service}`, `- Port: ${port}`, "");
  for (let index = 0; index < 500; index += 1) {
    lines.push(`- trailing note ${index}: see the runbook.`);
  }
  return `${lines.join("\n")}\n`;
}

export interface RecallPair {
  key: string;
  value: string;
}

/**
 * A set of associative-recall pairs. Keys are stable labels; values are
 * per-run nonces, so the pairs cannot be found in the workspace.
 */
export function recallPairs(
  ctx: TaskContext,
  count: number,
  prefix: string,
  keyPrefix = "svc",
): RecallPair[] {
  const width = Math.max(2, String(count).length);
  return Array.from({ length: count }, (_, index) => ({
    key: `${keyPrefix}-${String(index + 1).padStart(width, "0")}`,
    value: ctx.fact(`${prefix}_${index}`),
  }));
}

export function pairEntries(pairs: readonly RecallPair[]): Record<string, string> {
  return Object.fromEntries(pairs.map((pair) => [pair.key, pair.value]));
}

export function pairLines(pairs: readonly RecallPair[]): string {
  return pairs.map((pair) => `${pair.key}=${pair.value}`).join("; ");
}

export interface RegistryEntry {
  name: string;
  port: number;
}

/**
 * Long registry with current and retired ports. The retired values are decoys:
 * a correct answer names only the current ports.
 */
export function serviceRegistryDocument(
  current: readonly RegistryEntry[],
  retired: readonly RegistryEntry[],
): string {
  const lines: string[] = ["# Service registry", "", "Generated inventory of the storefront platform.", ""];
  for (let index = 0; index < 1200; index += 1) {
    lines.push(`- inventory note ${index}: synchronized by the platform job.`);
  }
  lines.push("", "## Current services", "");
  for (const entry of current) {
    lines.push(`- ${entry.name}: port ${entry.port}`);
  }
  lines.push("", "Retired ports appear below for historical reference only. Do not use them.", "");
  lines.push("## Retired services", "");
  for (const entry of retired) {
    lines.push(`- ${entry.name} (retired): port ${entry.port}`);
  }
  for (let index = 0; index < 800; index += 1) {
    lines.push(`- archive note ${index}: retained for audit.`);
  }
  return `${lines.join("\n")}\n`;
}
