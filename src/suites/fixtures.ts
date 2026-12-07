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
