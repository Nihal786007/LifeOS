import { HabitEngine } from "../../engines/HabitEngine.ts";
import { TaskRelationshipEngine } from "../../engines/TaskRelationshipEngine.ts";
import { isFocusCompletionRecord } from "../../focus/focusAudit.ts";
import type { TaskPriority } from "../../shared/types";
import type { AtlasIntelligenceReport } from "../coordinator/types";
import type { AtlasCanonicalState } from "../state/types";
import type { AtlasDailyPlan } from "../dailyPlan/composeDailyPlan";
import { MAX_EFFORTS, primeDate, type ActivityKey, type CapacityDay, type Effort, type PlanningInputs } from "./planningInputs.ts";

export interface PrimeClock {
  readonly date: string;
  readonly zone: string;
  readonly minute: number;
  readonly standardDay: boolean;
}
export interface PrimeActivity {
  readonly key: ActivityKey | `scenario:${number}`;
  readonly label: string;
  readonly source: "task" | "habit" | "scenario";
  readonly goalId?: number;
  readonly monthlyId?: number;
  readonly weeklyId?: number;
  readonly deadline?: string;
  readonly priorityDeadline?: string;
  readonly deadlineUnknown?: boolean;
  readonly priority?: TaskPriority;
  readonly rank: number;
  readonly effort?: Omit<Effort, "activity">;
  readonly earliestMinute?: number;
}
export interface PrimeGoal {
  readonly id: number;
  readonly label: string;
  readonly deadline?: string;
  readonly completedLinkedTasks: number;
}
export interface LifeSnapshot {
  readonly version: 1;
  readonly clock: PrimeClock;
  readonly verified: {
    readonly goals: readonly PrimeGoal[];
    readonly months: readonly { id: number; label: string; goalId?: number }[];
    readonly weeks: readonly { id: number; label: string; monthlyId?: number }[];
    readonly completedTasks: readonly number[];
    readonly scheduledHabits: number;
    readonly completedScheduledHabits: number;
    readonly recordedTaskCompletions: number;
    readonly recordedFocusSessions: number;
    readonly activeFocus?: { taskId: number; status: "running" | "paused" };
  };
  readonly userConfirmed: CapacityDay | null;
  readonly estimates: { readonly breakMinutes: number; readonly bufferMinutes: number };
  readonly derived: { readonly activities: readonly PrimeActivity[]; readonly warnings: AtlasDailyPlan["warnings"] };
  readonly missing: readonly string[];
  readonly stale: readonly string[];
  readonly conflicts: readonly string[];
}

export function primeClock(instant: Date): PrimeClock {
  const year = instant.getFullYear(), month = instant.getMonth(), day = instant.getDate();
  const midnight = new Date(year, month, day);
  const tomorrow = new Date(year, month, day + 1);
  return {
    date: [year, String(month + 1).padStart(2, "0"), String(day).padStart(2, "0")].join("-"),
    zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    minute: instant.getHours() * 60 + instant.getMinutes(),
    standardDay: tomorrow.getTime() - midnight.getTime() === 86_400_000 && midnight.getHours() === 0,
  };
}

export const clockLabel = (minute: number) => [Math.floor(minute / 60), minute % 60].map(n => String(n).padStart(2, "0")).join(":");
export function parseClock(value: string) {
  if (!/^(?:(?:[01]\d|2[0-3]):[0-5]\d|24:00)$/.test(value)) return NaN;
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

function uniqueById<T extends { id: number }>(items: readonly T[], label: string, conflicts: string[]) {
  const index = new Map<number, T>();
  const duplicates = new Set<number>();
  for (const item of items) {
    if (!Number.isSafeInteger(item.id) || item.id <= 0 || index.has(item.id) || duplicates.has(item.id)) {
      index.delete(item.id);
      duplicates.add(item.id);
    } else index.set(item.id, item);
  }
  if (duplicates.size) conflicts.push(`Some ${label} have ambiguous identities and were left out.`);
  return index;
}

/** Project the canonical read model into scheduling facts. Capture text, news, countdowns and provider data have no input path. */
export function buildLifeSnapshot(
  state: AtlasCanonicalState, report: AtlasIntelligenceReport, brief: AtlasDailyPlan | null,
  inputs: PlanningInputs, clock: PrimeClock, focus?: LifeSnapshot["verified"]["activeFocus"],
): LifeSnapshot {
  const missing: string[] = [], stale: string[] = [], conflicts: string[] = [];
  const goals = uniqueById(state.lifeGoals, "goals", conflicts);
  const months = uniqueById(state.monthlyTargets, "monthly outcomes", conflicts);
  const weeks = uniqueById(state.weeklyTargets, "weekly focuses", conflicts);
  const tasks = uniqueById(state.tasks, "tasks", conflicts);
  const habits = uniqueById(state.habitDefinitions, "habits", conflicts);
  const currentEvidence = report.snapshotCapturedAt === state.capturedAt && report.priorities.evaluatedAt === state.capturedAt &&
    report.understanding.date === clock.date;
  if (!currentEvidence) stale.push("The priority and risk read models need a refresh.");
  const order = new Map(currentEvidence ? report.priorities.rankedTasks.map(row => [row.taskId, row.rank]) : []);
  const efforts = new Map(inputs.effort.map(item => [item.activity, item]));
  const completedTasks: number[] = [];
  const completedByGoal = new Map<number, number>();
  const activities: PrimeActivity[] = [];
  const lookup = { week: (id: number) => weeks.get(id), month: (id: number) => months.get(id), goal: (id: number) => goals.get(id) };
  for (const task of tasks.values()) {
    const { weeklyTarget: week, monthlyTarget: month, lifeGoal: goal } = TaskRelationshipEngine.resolveTask(task, lookup);
    if (task.completed) {
      completedTasks.push(task.id);
      if (goal) completedByGoal.set(goal.id, (completedByGoal.get(goal.id) ?? 0) + 1);
      continue;
    }
    const key = `task:${task.id}` as const;
    const deadline = primeDate(task.dueDate) ? task.dueDate : undefined;
    activities.push({ key, label: task.title, source: "task", rank: order.get(task.id) ?? Number.MAX_SAFE_INTEGER,
      priority: task.priority, deadline, deadlineUnknown: task.dueDate !== undefined && deadline === undefined,
      weeklyId: week?.id, monthlyId: month?.id, goalId: goal?.id, effort: efforts.get(key) });
  }
  const scheduled = [...habits.values()].filter(item => !item.archived && HabitEngine.isScheduledForDate(item, clock.date));
  const completedHabits = new Set(state.habitCompletions.filter(item => item.date === clock.date).map(item => item.habitId));
  const completedScheduledHabits = scheduled.filter(item => completedHabits.has(item.id)).length;
  for (const habit of scheduled) {
    if (completedHabits.has(habit.id)) continue;
    const key = `habit:${habit.id}` as const;
    activities.push({ key, label: habit.name, source: "habit", rank: Number.MAX_SAFE_INTEGER,
      deadline: clock.date, effort: efforts.get(key) });
  }
  if (activities.some(item => item.deadlineUnknown)) missing.push("Review invalid saved deadlines before relying on the schedule.");
  if (activities.some(item => !item.effort)) missing.push("Some open work has no effort estimate.");
  if (activities.length > MAX_EFFORTS) conflicts.push(`There are more than ${MAX_EFFORTS} open items. Review a smaller scope before scheduling.`);
  const day = inputs.day?.date === clock.date && inputs.day.zone === clock.zone ? inputs.day : null;
  if (inputs.day && !day) stale.push("Saved hours and commitments are for a different date or time zone. Confirm today’s inputs.");
  if (!day || (day.minutes === null && !day.windows.length)) missing.push("Enter today’s available minutes or time windows.");
  if (focus) missing.push("A Focus session is open. Add a commitment if you want to protect its remaining time.");
  return {
    version: 1, clock, userConfirmed: day, estimates: { breakMinutes: inputs.breakMinutes, bufferMinutes: inputs.bufferMinutes },
    verified: {
      goals: [...goals.values()].filter(item => !item.completed).map(item => ({
        id: item.id, label: item.title, deadline: primeDate(item.targetDate) ? item.targetDate : undefined,
        completedLinkedTasks: completedByGoal.get(item.id) ?? 0,
      })),
      months: [...months.values()].filter(item => !item.completed).map(item => ({ id: item.id, label: item.title, goalId: item.goalId })),
      weeks: [...weeks.values()].filter(item => !item.completed).map(item => ({ id: item.id, label: item.title, monthlyId: item.monthlyTargetId })),
      completedTasks, scheduledHabits: scheduled.length, completedScheduledHabits,
      recordedTaskCompletions: state.executionHistory.filter(item => item.type === "task_completed").length,
      recordedFocusSessions: state.executionHistory.filter(isFocusCompletionRecord).length,
      ...(focus && tasks.has(focus.taskId) ? { activeFocus: focus } : {}),
    },
    derived: { activities, warnings: currentEvidence && brief?.date === clock.date ? brief.warnings : [] },
    missing, stale, conflicts,
  };
}
