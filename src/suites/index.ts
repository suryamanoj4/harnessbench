import type { Task } from "../types.js";
import { contextEfficiencyTask } from "./efficiency.js";
import { preferenceTask, skillTransferTask } from "./learning.js";
import { hygieneTask, retentionTask, updateTask } from "./memory.js";
import { staleNoteTask } from "./robustness.js";
import { projectScopeTask } from "./scoping.js";

export const allTasks: readonly Task[] = [
  retentionTask,
  updateTask,
  hygieneTask,
  projectScopeTask,
  preferenceTask,
  skillTransferTask,
  contextEfficiencyTask,
  staleNoteTask,
];

export function filterTasks(sections: readonly string[], ids: readonly string[]): readonly Task[] {
  return allTasks.filter((task) => {
    if (sections.length > 0 && !sections.includes(task.section)) return false;
    if (ids.length > 0 && !ids.includes(task.id)) return false;
    return true;
  });
}

export function listSections(): readonly string[] {
  return [...new Set(allTasks.map((task) => task.section))];
}
