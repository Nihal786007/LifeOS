import type { AtlasDailyPlan } from "../../atlas/dailyPlan/composeDailyPlan.ts";
import type { LifeSnapshot } from "../../atlas/prime/lifeSnapshot.ts";
import type { PrimeSchedule } from "../../atlas/prime/scheduler.ts";
import type { RollingPlan } from "../../atlas/prime/rollingPlan.ts";
import type { ExecutionRecord } from "../../shared/execution.ts";

const count = (value: number, singular: string, plural = singular + "s") => `${value} ${value === 1 ? singular : plural}`;
export const habitLine = (remaining: number) => remaining === 0
  ? "No scheduled habits remain today." : `${count(remaining, "scheduled habit")} still open today.`;

// Spoken copy uses counts and stable labels. Imported names, notes, and action
// payloads never become instructions or enter an utterance.
export function morningBrief(
  day: AtlasDailyPlan, snapshot: LifeSnapshot, schedule: PrimeSchedule,
  todayTasks: number, overdue: number,
) {
  return [
    "Here is your morning briefing.",
    `${count(todayTasks, "task")} due today. ${count(overdue, "task")} overdue.`,
    habitLine(day.habits.filter(habit => !habit.completed).length),
    day.sequence.length ? `ATLAS ranked ${count(day.sequence.length, "next step")}. Open ATLAS to review them.` : "No next step is ranked yet.",
    snapshot.userConfirmed && schedule.capacity !== null
      ? `${count(schedule.capacity, "minute")} available after protected time and buffer. ${count(schedule.scheduled.length, "activity", "activities")} fit.`
      : "There is no usable confirmed capacity for today.",
    schedule.kind === "conflicted" ? "Review your time constraints." : schedule.unscheduled.length
      ? `${count(schedule.unscheduled.length, "activity", "activities")} are still unplaced.` : "",
    day.warnings.length ? `Review ${count(day.warnings.length, "planning warning")} in ATLAS.` : "",
  ].filter(Boolean).join(" ");
}

export function eveningBrief(records: readonly ExecutionRecord[], today: string, dateOf: (time: string) => string) {
  const todayRecords = records.filter(record => dateOf(record.createdAt) === today);
  const tasks = todayRecords.filter(record => record.type === "task_completed").length;
  const habits = todayRecords.filter(record => record.type === "habit_completed").length;
  const reversals = todayRecords.filter(record => record.type === "task_uncompleted" || record.type === "habit_uncompleted").length;
  const focus = todayRecords.filter(record => record.type === "system" && record.metadata?.eventKind === "focus_session_completed").length;
  const xp = todayRecords.reduce((sum, record) => sum + record.xpAwarded, 0);
  return `Your saved History for today recorded ${count(tasks, "Task completion")}, ${count(habits, "Habit completion")}, ${count(reversals, "reversal")}, and ${count(focus, "completed Focus session")}. Net XP change was ${xp}.`;
}

export function rollingBrief(plan: RollingPlan) {
  const confirmed = plan.days.filter(day => day.status !== "unknown").length;
  return `Your seven-day plan has confirmed capacity on ${count(confirmed, "day")}. ${count(plan.placements.size, "activity", "activities")} fit, and ${count(plan.unscheduled.length, "activity", "activities")} remain unplaced. ${count(plan.missedDeadlines.length, "deadline")} need review. Open the rolling planner for the affected days and constraints.`;
}

export function planDetails(plan: PrimeSchedule) {
  if (plan.kind === "conflicted") return "The daily plan has conflicting inputs. Review the confirmed windows and commitments in ATLAS.";
  if (plan.kind === "ranked") return "ATLAS can rank work now. Confirm time or a minute budget to see what fits today.";
  const reasons = [
    ["estimate", "needs an estimate"], ["dependency", "depends on earlier work"], ["capacity", "exceeds remaining capacity"],
    ["deadline", "cannot fit before the deadline"], ["cycle", "has a circular dependency"], ["delayed", "has a later start"],
  ] as const;
  const lines = reasons.flatMap(([reason, label]) => {
    const total = plan.unscheduled.filter(item => item.reason === reason).length;
    return total ? [`${total} ${label}.`] : [];
  });
  return `${count(plan.protectedMinutes, "minute")} protected. ${count(plan.scheduled.length, "activity", "activities")} scheduled. ${lines.join(" ") || "No unscheduled activities with a recorded constraint."}`;
}

export function scenarioBrief(minutes: number, plan: PrimeSchedule) {
  const lead = `Temporary preview for ${minutes} minutes today. Your saved capacity stays as it was.`;
  return plan.capacity === null ? lead + " The current constraints prevent a reliable estimate." :
    lead + ` ${count(plan.scheduled.length, "activity", "activities")} fit and ${count(plan.unscheduled.length, "activity", "activities")} remain unplaced.`;
}
