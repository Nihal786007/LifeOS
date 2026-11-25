import type { LifeSnapshot, PrimeActivity, PrimeGoal } from "./lifeSnapshot";
import { isInteger, primeDate, validCommitment, type Commitment } from "./planningInputs.ts";
import { scheduleDay, type PrimeSchedule, type ScheduleMode } from "./scheduler.ts";

export type GoalStatus = "fits" | "capacity-constrained" | "deadline-at-risk" | "blocked" | "insufficient";
export interface GoalAssessment {
  readonly goal: PrimeGoal;
  readonly status: GoalStatus;
  readonly reasons: readonly string[];
  readonly options: readonly string[];
}

/** Today is the only verified capacity horizon. No extrapolation from XP or historic effort. */
export function assessGoals(snapshot: LifeSnapshot, plan: PrimeSchedule): readonly GoalAssessment[] {
  const scheduled = new Set(plan.scheduled.map(entry => entry.item.key));
  const unfitted = new Map(plan.unscheduled.map(entry => [entry.item.key, entry.reason]));
  const byGoal = new Map<number, PrimeActivity[]>();
  for (const item of snapshot.derived.activities) {
    if (item.goalId === undefined) continue;
    const items = byGoal.get(item.goalId) ?? [];
    items.push(item);
    byGoal.set(item.goalId, items);
  }
  const weeksWithWork = new Set(snapshot.derived.activities.map(item => item.weeklyId));
  const monthsWithWeeks = new Set(snapshot.verified.weeks.map(week => week.monthlyId));
  const monthGoal = new Map(snapshot.verified.months.map(month => [month.id, month.goalId]));
  const unscopedWork = new Set([
    ...snapshot.verified.months.filter(month => !monthsWithWeeks.has(month.id)).map(month => month.goalId),
    ...snapshot.verified.weeks.filter(week => !weeksWithWork.has(week.id))
      .map(week => monthGoal.get(week.monthlyId ?? 0)),
  ]);
  return snapshot.verified.goals.map(goal => {
    const activities = byGoal.get(goal.id) ?? [];
    const reasons: string[] = [], options: string[] = [];
    let status: GoalStatus = "insufficient";
    if (!goal.deadline) reasons.push("A confirmed goal deadline is missing.");
    if (!activities.length || unscopedWork.has(goal.id)) {
      reasons.push("Some remaining milestones have no linked unfinished tasks to estimate.");
      options.push("Review the remaining milestone scope in Planning.");
    }
    if (activities.length && goal.deadline && goal.deadline < snapshot.clock.date) {
      status = "deadline-at-risk"; reasons.push("The saved goal deadline has passed while linked work is still open.");
      options.push("Review the milestone scope and whether its saved deadline still applies.");
    } else if (activities.some(item => ["dependency", "cycle"].includes(unfitted.get(item.key) ?? ""))) {
      status = "blocked"; reasons.push("An unfinished goal task has an unresolved prerequisite.");
      options.push("Resolve the dependency before assigning more time to the task.");
    } else if (activities.some(item => unfitted.get(item.key) === "capacity")) {
      status = goal.deadline === snapshot.clock.date ? "deadline-at-risk" : "capacity-constrained";
      reasons.push("Some estimated goal work could not fit in today’s shared capacity.");
      options.push("Review lower-priority work, available time, or whether suitable tasks can be split.");
      if (goal.deadline && goal.deadline > snapshot.clock.date) reasons.push("Capacity on later days is unknown.");
    } else if (goal.deadline && activities.length && !unscopedWork.has(goal.id) && activities.every(item => scheduled.has(item.key))) {
      status = "fits";
      reasons.push("All linked open tasks fit in today’s plan at their upper estimates alongside the other selected work.");
      reasons.push("This assessment assumes the recorded tasks cover the remaining work.");
    } else if (activities.length) {
      reasons.push("Some work lacks estimates, capacity, or verified execution time in today’s plan.");
      options.push("Confirm today’s available time and estimate the remaining work.");
    }
    if (activities.some(item => item.deadline !== undefined && item.deadline < snapshot.clock.date)) {
      reasons.push("At least one linked task is already overdue; fitting it today does not change its original deadline.");
    }
    if (goal.completedLinkedTasks) reasons.push(`${goal.completedLinkedTasks} linked tasks are recorded complete. Past completions do not estimate future capacity.`);
    return { goal, status, reasons, options };
  });
}

type TaskKey = `task:${number}`;
export type PrimeScenario =
  | { readonly kind: "capacity"; readonly minutes: number }
  | { readonly kind: "urgent"; readonly title: string; readonly minutes: number }
  | { readonly kind: "priority"; readonly task: TaskKey; readonly priority: "high" | "medium" | "low" }
  | { readonly kind: "deadline"; readonly task: TaskKey; readonly deadline: string }
  | { readonly kind: "delay"; readonly task: TaskKey; readonly start: number }
  | { readonly kind: "estimate"; readonly task: TaskKey; readonly minutes: number }
  | { readonly kind: "commitment"; readonly commitment: Commitment };

export function compareScenario(snapshot: LifeSnapshot, baseline: PrimeSchedule, scenario: PrimeScenario, mode: ScheduleMode = "recommended") {
  let day = snapshot.userConfirmed;
  let activities = snapshot.derived.activities;
  const error = (message: string) => ({ kind: "invalid", message } as const);
  if (!day || (baseline.kind !== "timed" && baseline.kind !== "budget")) return error("Set enough information for today’s baseline plan first.");
  if (scenario.kind === "capacity") {
    const maximum = (baseline.capacity ?? 0) + baseline.protectedMinutes + snapshot.estimates.bufferMinutes;
    if (!isInteger(scenario.minutes, 0, 1440) || scenario.minutes >= maximum) return error("Enter fewer minutes than today’s current budget.");
    day = { ...day, minutes: scenario.minutes };
  } else if (scenario.kind === "commitment") {
    if (!validCommitment(scenario.commitment) || scenario.commitment.end <= snapshot.clock.minute ||
        scenario.commitment.activity !== null) return error("Enter a named future window ending after it starts.");
    day = { ...day, commitments: [...day.commitments, scenario.commitment] };
  } else if (scenario.kind === "urgent") {
    if (!scenario.title.trim() || scenario.title.length > 120 || !isInteger(scenario.minutes, 1, 1440)) {
      return error("Give the new work a short name and positive estimate.");
    }
    activities = [...activities, { key: "scenario:1", source: "scenario", label: scenario.title.trim(), rank: 0,
      deadline: snapshot.clock.date, effort: { minimum: scenario.minutes, maximum: scenario.minutes, split: false, dependsOn: [] } }];
  } else {
    const item = activities.find(activity => activity.key === scenario.task);
    if (!item || item.source !== "task") return error("Select an open canonical task.");
    let adjusted: PrimeActivity;
    if (scenario.kind === "priority") {
      adjusted = { ...item, priority: scenario.priority };
    } else if (scenario.kind === "deadline") {
      if (!primeDate(scenario.deadline) || (item.deadline !== undefined && scenario.deadline >= item.deadline)) {
        return error("Choose a valid earlier deadline.");
      }
      adjusted = { ...item, deadline: scenario.deadline, deadlineUnknown: false };
    } else if (scenario.kind === "delay") {
      if (!isInteger(scenario.start, snapshot.clock.minute + 1, 1440)) return error("Choose a later time today or delay until tomorrow.");
      adjusted = { ...item, earliestMinute: scenario.start };
    } else {
      if (!isInteger(scenario.minutes, 1, 1440)) return error("Enter a positive estimate in minutes.");
      adjusted = { ...item, effort: { minimum: scenario.minutes, maximum: scenario.minutes,
        split: item.effort?.split ?? false, dependsOn: item.effort?.dependsOn ?? [] } };
    }
    activities = activities.map(activity => activity.key === item.key ? adjusted : activity);
  }
  const changed = { ...snapshot, userConfirmed: day, derived: { ...snapshot.derived, activities } };
  const schedule = scheduleDay(changed, scenario.kind === "priority" ? "declared-priority" : mode);
  const before = new Set(baseline.scheduled.map(entry => entry.item.key));
  const after = new Set(schedule.scheduled.map(entry => entry.item.key));
  const deferred = baseline.scheduled.filter(entry => !after.has(entry.item.key)).map(entry => entry.item);
  const gained = schedule.scheduled.filter(entry => !before.has(entry.item.key)).map(entry => entry.item);
  return {
    kind: "comparison" as const, schedule, deferred, gained,
    deadlinePressure: deferred.filter(item => item.deadline !== undefined),
    affectedGoals: snapshot.verified.goals.filter(goal => deferred.some(item => item.goalId === goal.id) || gained.some(item => item.goalId === goal.id)),
    goals: assessGoals(changed, schedule),
  };
}
