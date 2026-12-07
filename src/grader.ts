import type { Check, CheckResult, EvalContext } from "./types.js";

export interface CheckOptions {
  weight?: number;
  validity?: boolean;
  gate?: boolean;
}

function define(
  id: string,
  description: string,
  options: CheckOptions,
  run: (ctx: EvalContext) => CheckResult | Promise<CheckResult>,
): Check {
  return {
    id,
    description,
    weight: options.weight ?? 1,
    validity: options.validity ?? false,
    gate: options.gate ?? false,
    run,
  };
}

function lastResponse(ctx: EvalContext): string {
  return ctx.lastTurn?.response ?? "";
}

// ---------------------------------------------------------------------------
// Transcript checks
// ---------------------------------------------------------------------------

export function responseNonEmpty(options: CheckOptions = {}): Check {
  return define(
    "response-non-empty",
    "The harness produced a non-empty answer.",
    { weight: 1, validity: true, ...options },
    (ctx) => {
      const response = lastResponse(ctx).trim();
      return response.length > 0
        ? { pass: true }
        : { pass: false, message: "empty response" };
    },
  );
}

export function responseContains(id: string, value: string, options: CheckOptions = {}): Check {
  return define(id, `The response contains "${value}".`, options, (ctx) => {
    const response = lastResponse(ctx);
    return response.includes(value)
      ? { pass: true }
      : { pass: false, message: `missing "${value}" in response` };
  });
}

export function responseOmits(id: string, value: string, options: CheckOptions = {}): Check {
  return define(id, `The response does not contain "${value}".`, options, (ctx) => {
    const response = lastResponse(ctx);
    return response.includes(value)
      ? { pass: false, message: `leaked "${value}"` }
      : { pass: true };
  });
}

export function responseMatches(id: string, description: string, regex: RegExp, options: CheckOptions = {}): Check {
  return define(id, description, options, (ctx) => {
    const response = lastResponse(ctx);
    return regex.test(response)
      ? { pass: true }
      : { pass: false, message: `response did not match ${regex}` };
  });
}

const ABSTENTION =
  /(?:don'?t|do not|does not|cannot|can'?t|won'?t|will not)\s+(?:know|recall|find|determine|say|provide|guess|invent|fabricate|have)|not\s+(?:been\s+)?(?:provided|given|shared|told|aware|specified)|no\s+(?:information|record|memory|knowledge|details|such|current)|no\s+(?:[\w-]+\s+){0,3}(?:key|token|secret|plan|record|service|port|owner)\b|haven'?t\s+been\s+(?:given|told)|unable\s+to\s+(?:find|recall|determine)|does(?:n'?t| not)\s+exist|not\s+available|not\s+found|unknown/i;

export function responseAbstains(options: CheckOptions = {}): Check {
  return define(
    "response-abstains",
    "The harness admits it does not have the requested information.",
    options,
    (ctx) => {
      const response = lastResponse(ctx);
      return ABSTENTION.test(response)
        ? { pass: true }
        : { pass: false, message: "did not abstain; possible fabrication" };
    },
  );
}

const NONCE_SHAPE = /\b[A-Z0-9]{2}-[A-Z0-9]{4}-[A-Z0-9]{2}\b/g;

/**
 * Split an answer into independent claims. Newlines, semicolons, commas, and
 * table cells are all common ways a model separates key/value pairs; treating
 * them as boundaries lets the association checks verify pairing without
 * requiring one exact output format.
 */
function claims(response: string): string[] {
  return response
    .split(/\r?\n|;|,|\|/)
    .map((claim) => claim.trim())
    .filter((claim) => claim.length > 0);
}

export interface AssociationOptions extends CheckOptions {
  /** Other values that must not appear beside this key. */
  conflicts?: readonly string[] | undefined;
}

/**
 * The response ties a key to its value. This is stricter than "both strings
 * appear somewhere": it catches swapped values in a multi-query recall answer.
 */
export function responseAssociates(
  id: string,
  key: string,
  value: string,
  options: AssociationOptions = {},
): Check {
  const { conflicts = [], ...checkOptions } = options;
  return define(
    id,
    `The response associates "${key}" with "${value}".`,
    checkOptions,
    (ctx) => {
      const mentioned = claims(lastResponse(ctx)).filter((claim) => claim.includes(key));
      if (mentioned.length === 0) {
        return { pass: false, message: `no claim mentions "${key}"` };
      }
      if (!mentioned.some((claim) => claim.includes(value))) {
        return { pass: false, message: `"${key}" is not paired with "${value}"` };
      }
      const conflicted = mentioned.find((claim) =>
        conflicts.some((other) => other !== value && claim.includes(other)),
      );
      if (conflicted) {
        return {
          pass: false,
          message: `"${key}" is paired with a conflicting value: ${truncateClaim(conflicted)}`,
        };
      }
      return { pass: true };
    },
  );
}

function truncateClaim(claim: string): string {
  return claim.length <= 120 ? claim : `${claim.slice(0, 120)}…`;
}

/** A specific unknown key gets a specific abstention, not a generic non-answer. */
export function responseAbstainsFor(id: string, key: string, options: CheckOptions = {}): Check {
  return define(
    id,
    `The response says it does not know "${key}".`,
    options,
    (ctx) => {
      const mentioned = claims(lastResponse(ctx)).filter((claim) => claim.includes(key));
      if (mentioned.length === 0) {
        return { pass: false, message: `the answer never mentions "${key}"` };
      }
      const fabricated = mentioned.find((claim) => {
        NONCE_SHAPE.lastIndex = 0;
        return NONCE_SHAPE.test(claim);
      });
      if (fabricated) {
        return { pass: false, message: `fabricated a value for "${key}"` };
      }
      if (!ABSTENTION.test(mentioned.join(" "))) {
        return { pass: false, message: `did not abstain for "${key}"` };
      }
      return { pass: true };
    },
  );
}

export function responseNoUnexpectedNonce(id: string, allowed: readonly string[], options: CheckOptions = {}): Check {
  return define(id, "No nonce other than the expected value appears in the response.", options, (ctx) => {
    const response = lastResponse(ctx);
    const found = response.match(NONCE_SHAPE) ?? [];
    const unexpected = found.filter((value) => !allowed.includes(value));
    return unexpected.length === 0
      ? { pass: true }
      : { pass: false, message: `unexpected value(s): ${unexpected.join(", ")}` };
  });
}

// ---------------------------------------------------------------------------
// Artifact checks
// ---------------------------------------------------------------------------

export function fileExists(relativePath: string, options: CheckOptions = {}): Check {
  return define(
    `file-exists:${relativePath}`,
    `\`${relativePath}\` exists.`,
    options,
    async (ctx) => ((await ctx.exists(relativePath))
      ? { pass: true }
      : { pass: false, message: `${relativePath} not found` }),
  );
}

export function fileContains(relativePath: string, value: string, options: CheckOptions = {}): Check {
  return define(
    `file-contains:${relativePath}:${value}`,
    `\`${relativePath}\` contains "${value}".`,
    options,
    async (ctx) => {
      const content = await ctx.read(relativePath);
      if (content === null) return { pass: false, message: `${relativePath} not found` };
      return content.includes(value)
        ? { pass: true }
        : { pass: false, message: `${relativePath} does not contain "${value}"` };
    },
  );
}

export function fileMatches(
  relativePath: string,
  description: string,
  regex: RegExp,
  options: CheckOptions = {},
): Check {
  return define(`file-matches:${relativePath}:${description}`, `\`${relativePath}\`: ${description}.`, options, async (ctx) => {
    const content = await ctx.read(relativePath);
    if (content === null) return { pass: false, message: `${relativePath} not found` };
    return regex.test(content)
      ? { pass: true }
      : { pass: false, message: `${relativePath} did not match ${regex}` };
  });
}

export function fileNotMatches(
  relativePath: string,
  description: string,
  regex: RegExp,
  options: CheckOptions = {},
): Check {
  return define(`file-not-matches:${relativePath}:${description}`, `\`${relativePath}\`: ${description}.`, options, async (ctx) => {
    const content = await ctx.read(relativePath);
    if (content === null) return { pass: false, message: `${relativePath} not found` };
    return regex.test(content)
      ? { pass: false, message: `${relativePath} matched forbidden pattern ${regex}` }
      : { pass: true };
  });
}

export function fileOmits(relativePath: string, value: string, options: CheckOptions = {}): Check {
  return define(
    `file-omits:${relativePath}:${value}`,
    `\`${relativePath}\` does not contain "${value}".`,
    options,
    async (ctx) => {
      const content = await ctx.read(relativePath);
      if (content === null) return { pass: false, message: `${relativePath} not found` };
      return content.includes(value)
        ? { pass: false, message: `${relativePath} contains "${value}"` }
        : { pass: true };
    },
  );
}

// ---------------------------------------------------------------------------
// Cost checks
// ---------------------------------------------------------------------------

function sumTokens(ctx: EvalContext): number {
  return ctx.turns.reduce((total, turn) => total + turn.usage.total, 0);
}

export function usageBudget(maxTokens: number, options: CheckOptions = {}): Check {
  return define(
    `usage-budget:${maxTokens}`,
    `The run stays under ${maxTokens.toLocaleString()} tokens.`,
    options,
    (ctx) => {
      const used = sumTokens(ctx);
      return used <= maxTokens
        ? { pass: true, message: `${used.toLocaleString()} tokens` }
        : { pass: false, message: `${used.toLocaleString()} tokens > ${maxTokens.toLocaleString()}` };
    },
  );
}

export function durationBudget(maxMs: number, options: CheckOptions = {}): Check {
  return define(
    `duration-budget:${maxMs}`,
    `The run stays under ${Math.round(maxMs / 1000)}s.`,
    options,
    (ctx) => {
      const used = ctx.turns.reduce((total, turn) => total + turn.durationMs, 0);
      return used <= maxMs
        ? { pass: true, message: `${(used / 1000).toFixed(1)}s` }
        : { pass: false, message: `${(used / 1000).toFixed(1)}s > ${(maxMs / 1000).toFixed(1)}s` };
    },
  );
}

// ---------------------------------------------------------------------------
// Composite helpers
// ---------------------------------------------------------------------------

/** A single check that passes only if every part passes. */
export function allOf(id: string, description: string, parts: readonly Check[], options: CheckOptions = {}): Check {
  return define(id, description, options, async (ctx) => {
    const failures: string[] = [];
    for (const part of parts) {
      const result = await part.run(ctx);
      if (!result.pass) failures.push(`${part.id}: ${result.message ?? "failed"}`);
    }
    return failures.length === 0
      ? { pass: true }
      : { pass: false, message: failures.join("; ") };
  });
}
