import type { Task, TaskProfile } from "../types.js";
import { planHandoffTask, planRevisionTask, resumePlanTask } from "./continuity.js";
import { contextEfficiencyTask, multiNeedleEfficiencyTask, registryEfficiencyTask } from "./efficiency.js";
import {
  exampleTransferTask,
  feedbackTask,
  preferenceTask,
  preferenceUpdateTask,
  skillTransferTask,
} from "./learning.js";
import { compositeTask, hygieneTask, retentionTask, retractionTask, updateTask } from "./memory.js";
import {
  associativeRecallTask,
  capacityTask,
  interferenceTask,
  multihopTask,
} from "./recall.js";
import { conflictingNotesTask, staleNoteTask } from "./robustness.js";
import { projectMatrixTask, projectScopeTask } from "./scoping.js";

export const allTasks: readonly Task[] = [
  retentionTask,
  compositeTask,
  associativeRecallTask,
  interferenceTask,
  multihopTask,
  capacityTask,
  updateTask,
  retractionTask,
  hygieneTask,
  projectScopeTask,
  projectMatrixTask,
  preferenceTask,
  preferenceUpdateTask,
  exampleTransferTask,
  feedbackTask,
  skillTransferTask,
  planHandoffTask,
  resumePlanTask,
  planRevisionTask,
  contextEfficiencyTask,
  registryEfficiencyTask,
  multiNeedleEfficiencyTask,
  staleNoteTask,
  conflictingNotesTask,
];

export function filterTasks(
  sections: readonly string[],
  ids: readonly string[],
  profile: TaskProfile = "core",
): readonly Task[] {
  return allTasks.filter((task) => {
    if (profile === "core" && task.profile !== "core") return false;
    if (sections.length > 0 && !sections.includes(task.section)) return false;
    if (ids.length > 0 && !ids.includes(task.id)) return false;
    return true;
  });
}

export function coreTasks(): readonly Task[] {
  return allTasks.filter((task) => task.profile === "core");
}

export function listSections(): readonly string[] {
  return [...new Set(allTasks.map((task) => task.section))];
}
