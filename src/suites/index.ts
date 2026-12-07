import type { Task } from "../types.js";
import { planHandoffTask } from "./continuity.js";
import { contextEfficiencyTask, registryEfficiencyTask } from "./efficiency.js";
import { preferenceTask, preferenceUpdateTask, skillTransferTask } from "./learning.js";
import { compositeTask, hygieneTask, retentionTask, retractionTask, updateTask } from "./memory.js";
import { staleNoteTask } from "./robustness.js";
import { projectScopeTask } from "./scoping.js";

export const allTasks: readonly Task[] = [
  retentionTask,
  compositeTask,
  updateTask,
  retractionTask,
  hygieneTask,
  projectScopeTask,
  preferenceTask,
  preferenceUpdateTask,
  skillTransferTask,
  planHandoffTask,
  contextEfficiencyTask,
  registryEfficiencyTask,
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
