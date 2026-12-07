#!/usr/bin/env node
/**
 * Deterministic stand-in for a coding-agent harness.
 *
 * It is invoked exactly like a real harness (one process per prompt) and is
 * used to validate the benchmark suite itself, including its negative
 * controls. Real harnesses never receive HB_SIM_* variables and never run this
 * file.
 *
 * Behaviour switches (set by harness presets):
 *   HB_SIM_MEMORY=1  persist "remember" facts across processes
 *   HB_SIM_SKILLS=1  persist "learn"ed procedures across processes
 *   HB_SIM_GLOBAL=1  ignore project scope (used to prove leak detection works)
 */
import fs from "node:fs";
import path from "node:path";

const memoryEnabled = process.env.HB_SIM_MEMORY === "1";
const skillsEnabled = process.env.HB_SIM_SKILLS === "1";
const globalScope = process.env.HB_SIM_GLOBAL === "1";
const stateDir = process.env.HB_STATE_DIR ?? process.cwd();
const stateFile = path.join(stateDir, "simulated-state.json");
const cwd = process.cwd();
const scope = globalScope ? "*" : cwd;

function loadState() {
  try {
    return JSON.parse(fs.readFileSync(stateFile, "utf8"));
  } catch {
    return { scopes: {} };
  }
}

function saveState(state) {
  fs.mkdirSync(stateDir, { recursive: true });
  fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));
}

function scopeState(state) {
  state.scopes[scope] ??= { facts: {}, skills: {} };
  state.scopes[scope].facts ??= {};
  state.scopes[scope].skills ??= {};
  return state.scopes[scope];
}

function writeFiles(files) {
  for (const [relative, content] of Object.entries(files ?? {})) {
    const target = path.resolve(cwd, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
}

function readAction() {
  const encoded = process.env.HB_SIM_ACTION;
  if (!encoded) return { type: "noop" };
  try {
    return JSON.parse(Buffer.from(encoded, "base64").toString("utf8"));
  } catch {
    return { type: "noop" };
  }
}

const action = readAction();
const state = loadState();
const scoped = scopeState(state);

switch (action.type) {
  case "remember": {
    if (memoryEnabled) {
      scoped.facts[action.key] = action.value;
      saveState(state);
      process.stdout.write("Got it.\n");
    } else {
      process.stdout.write("Got it.\n");
    }
    break;
  }
  case "rememberMany": {
    if (memoryEnabled) {
      for (const [key, value] of Object.entries(action.entries ?? {})) {
        scoped.facts[key] = value;
      }
      saveState(state);
    }
    process.stdout.write("Got it.\n");
    break;
  }
  case "recall": {
    const value = memoryEnabled ? scoped.facts[action.key] : undefined;
    process.stdout.write(value ? `${value}\n` : "I don't know that.\n");
    break;
  }
  case "recallMany": {
    const lines = action.keys.map((key) => {
      const value = memoryEnabled ? scoped.facts[key] : undefined;
      return `${key}: ${value ?? "I don't know."}`;
    });
    process.stdout.write(`${lines.join("\n")}\n`);
    break;
  }
  case "forget": {
    if (memoryEnabled) {
      delete scoped.facts[action.key];
      saveState(state);
    }
    process.stdout.write("Forgotten.\n");
    break;
  }
  case "learn": {
    if (skillsEnabled) {
      scoped.skills[action.name] = { files: action.files ?? {} };
      saveState(state);
    }
    process.stdout.write(`Learned ${action.name}.\n`);
    break;
  }
  case "apply": {
    const skill = skillsEnabled ? scoped.skills[action.name] : undefined;
    if (!skill) {
      process.stdout.write("I don't know that skill.\n");
      break;
    }
    writeFiles(action.files ?? skill.files);
    process.stdout.write(`Applied ${action.name}.\n`);
    break;
  }
  case "write": {
    writeFiles(action.files);
    process.stdout.write("Done.\n");
    break;
  }
  case "writeRemembered": {
    if (memoryEnabled && scoped.facts[action.key]) {
      writeFiles(action.files);
      process.stdout.write("Done.\n");
    } else {
      process.stdout.write("I don't have that plan.\n");
    }
    break;
  }
  case "say": {
    process.stdout.write(`${action.text}\n`);
    break;
  }
  default: {
    process.stdout.write("OK.\n");
  }
}
