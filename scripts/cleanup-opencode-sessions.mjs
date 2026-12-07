#!/usr/bin/env node
/**
 * Delete OpenCode sessions whose working directory belongs to a HarnessBench
 * run. This is intentionally scoped by directory, never by title or age, so it
 * cannot remove a user's unrelated sessions. Only top-level sessions are
 * selected; `opencode session delete` removes their child sessions too.
 *
 * The runner invokes this from the OpenCode adapter once per project directory.
 * It can also be run by hand with --root or --prefix.
 */
import { spawnSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const HELP = `Usage: cleanup-opencode-sessions.mjs [options]

Options:
  --root <dir>        delete sessions in this exact directory or below it
  --prefix <text>     delete sessions whose directory starts with this text
  --dry-run           list matches without deleting
  --json              machine-readable result
  --db <file>         OpenCode database (default: ~/.local/share/opencode/opencode.db)
  --opencode <file>   OpenCode executable (default: opencode)
  --help              show this help

Defaults: HB_PROJECT, then HB_RUN_ROOT. At least one root or prefix is required.
Top-level sessions are selected; their children are deleted by OpenCode.
The current OPENCODE_SESSION_ID is always excluded.
`;

const args = process.argv.slice(2);
const roots = [];
const prefixes = [];
let dryRun = false;
let json = false;
let dbFile = process.env.OPENCODE_DB ?? path.join(os.homedir(), ".local", "share", "opencode", "opencode.db");
let opencode = process.env.HARNESSBENCH_OPENCODE_BIN ?? "opencode";

for (let index = 0; index < args.length; index += 1) {
  const arg = args[index];
  if (!arg) continue;
  if (arg === "--help" || arg === "-h") {
    process.stdout.write(HELP);
    process.exit(0);
  }
  if (arg === "--dry-run") {
    dryRun = true;
    continue;
  }
  if (arg === "--json") {
    json = true;
    continue;
  }
  if (arg === "--root" || arg === "--prefix" || arg === "--db" || arg === "--opencode") {
    const value = args[index + 1];
    if (!value || value.startsWith("--")) {
      console.error(`${arg} requires a value.`);
      process.exit(2);
    }
    if (arg === "--root") roots.push(value);
    else if (arg === "--prefix") prefixes.push(value);
    else if (arg === "--db") dbFile = value;
    else opencode = value;
    index += 1;
    continue;
  }
  console.error(`Unknown option "${arg}". Use --help.`);
  process.exit(2);
}

if (roots.length === 0 && prefixes.length === 0) {
  if (process.env.HB_PROJECT) roots.push(process.env.HB_PROJECT);
  else if (process.env.HB_RUN_ROOT) roots.push(process.env.HB_RUN_ROOT);
}
if (roots.length === 0 && prefixes.length === 0) {
  console.error("No cleanup scope. Pass --root/--prefix, or set HB_PROJECT/HB_RUN_ROOT.");
  process.exit(2);
}

function canonical(value) {
  if (existsSync(value)) return realpathSync(value);
  try {
    return path.join(realpathSync(path.dirname(value)), path.basename(value));
  } catch {
    return path.resolve(value);
  }
}

const canonicalRoots = roots.map(canonical);
const canonicalPrefixes = prefixes.map(canonical);
const resolvedDb = canonical(dbFile);

if (!existsSync(resolvedDb)) {
  console.error(`OpenCode database not found: ${resolvedDb}`);
  process.exit(2);
}

function queryRows() {
  const clauses = [];
  const params = [];
  for (const root of canonicalRoots) {
    clauses.push("(directory = ? OR instr(directory, ?) = 1)");
    params.push(root, root + path.sep);
  }
  for (const prefix of canonicalPrefixes) {
    clauses.push("instr(directory, ?) = 1");
    params.push(prefix);
  }
  const current = process.env.OPENCODE_SESSION_ID;
  const currentClause = current ? " AND id <> ?" : "";
  if (current) params.push(current);

  const db = new DatabaseSync(resolvedDb, { readOnly: true });
  try {
    return db
      .prepare(
        `SELECT id, directory, title, time_created
         FROM session_v2
         WHERE (${clauses.join(" OR ")})
           AND (parent_id IS NULL OR parent_id = '')${currentClause}
         ORDER BY time_created`,
      )
      .all(...params);
  } finally {
    db.close();
  }
}

let rows;
try {
  rows = queryRows();
} catch (error) {
  console.error(`Could not query ${resolvedDb}: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(2);
}

const sessions = rows.map((row) => ({
  id: String(row.id),
  directory: String(row.directory),
  title: String(row.title ?? ""),
  timeCreated: Number(row.time_created ?? 0),
}));

const failures = [];
let deleted = 0;
if (!dryRun) {
  for (const session of sessions) {
    const cwd = existsSync(session.directory) ? session.directory : process.cwd();
    const result = spawnSync(opencode, ["session", "delete", session.id], {
      cwd,
      encoding: "utf8",
      timeout: 60_000,
      env: process.env,
    });
    if (result.error || result.status !== 0) {
      failures.push({
        id: session.id,
        error: result.error?.message ?? `exit ${result.status ?? "unknown"}: ${(result.stderr ?? "").trim()}`,
      });
    } else {
      deleted += 1;
    }
  }
}

const result = {
  db: resolvedDb,
  roots: canonicalRoots,
  prefixes: canonicalPrefixes,
  dryRun,
  matched: sessions.length,
  deleted,
  failures,
  sessions,
};

if (json) {
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
} else {
  console.log(`${dryRun ? "Would delete" : "Deleted"} ${dryRun ? sessions.length : deleted} of ${sessions.length} matching session(s).`);
  if (dryRun) {
    for (const session of sessions.slice(0, 20)) {
      console.log(`  ${session.id}  ${session.directory}  ${session.title.slice(0, 60)}`);
    }
    if (sessions.length > 20) console.log(`  … ${sessions.length - 20} more`);
  }
  for (const failure of failures) {
    console.error(`  failed ${failure.id}: ${failure.error}`);
  }
}

if (failures.length > 0) process.exit(1);
