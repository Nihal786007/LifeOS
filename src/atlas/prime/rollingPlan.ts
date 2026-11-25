import { HabitEngine } from "../../engines/HabitEngine.ts";
import type { AtlasCanonicalState } from "../state/types";
import type { LifeSnapshot, PrimeActivity } from "./lifeSnapshot";
import type { CapacityDay, PlanningInputs } from "./planningInputs";
import { isInteger } from "./planningInputs.ts";
import { scheduleDay, type PrimeSchedule, type ScheduleMode } from "./scheduler.ts";

export function rollingDates(today: string, zone = Intl.DateTimeFormat().resolvedOptions().timeZone) {
  const dayMs = 86_400_000;
  const formatter = new Intl.DateTimeFormat("en-CA", { timeZone: zone, calendar: "iso8601",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  function civilTime(timestamp: number) {
    const parts = Object.fromEntries(formatter.formatToParts(timestamp).map(part => [part.type, Number(part.value)]));
    return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
  }
  function midnight(nominal: number) {
    let candidate = nominal;
    for (let i = 0; i < 4; i++) {
      const difference = nominal - civilTime(candidate);
      if (!difference) return candidate;
      candidate += difference;
    }
    return NaN;
  }
  const nominal = Date.parse(today + "T00:00:00Z");
  const edges = Array.from({ length: 8 }, (_, offset) => midnight(nominal + offset * dayMs));
  return Array.from({ length: 7 }, (_, offset) => {
    const civil = nominal + offset * dayMs, start = edges[offset], end = edges[offset + 1];
    const standardDay = end - start === dayMs && civilTime(start - 60_000) === civil - 60_000 &&
      civilTime(start + dayMs / 2) === civil + dayMs / 2;
    return { date: new Date(civil).toISOString().slice(0, 10), zone, minute: 0, standardDay };
  });
}

type Key = PrimeActivity["key"];
type Day = { date: string; status: "unknown" | "confirmed"; plan?: PrimeSchedule };
export interface RollingPlan {
  readonly days: readonly Day[];
  readonly placements: ReadonlyMap<Key, string>;
  readonly reserved: ReadonlyMap<Key, string>;
  readonly unscheduled: readonly PrimeActivity[];
  readonly missedDeadlines: readonly PrimeActivity[];
  readonly unestimatedHabits: number;
  readonly findings: readonly { id: string; title: string; detail: string }[];
}

/** A bounded pass over the same daily constraint engine, carrying only fully assigned tasks forward. */
export function buildRollingPlan(state: AtlasCanonicalState, snapshot: LifeSnapshot, inputs: PlanningInputs,
  mode: ScheduleMode = inputs.orderPreference?.enabled ? "shorter-first" : "recommended"): RollingPlan {
  const dates = rollingDates(snapshot.clock.date, snapshot.clock.zone);
  const byDate = new Map<string, CapacityDay>((inputs.futureDays ?? []).filter(day => day.zone === snapshot.clock.zone)
    .map(day => [day.date, day]));
  const placements = new Map<Key, string>(), reserved = new Map<Key, string>();
  const tasks = snapshot.derived.activities.filter(item => item.source === "task");
  const taskById = new Map(tasks.map(item => [Number(item.key.slice(5)), item]));
  const pressure = new Map(tasks.flatMap(item => item.deadline ? [[item.key, item.deadline] as const] : []));
  // A rolling deadline also gives its prerequisites earlier pressure, even
  // when there is no availability on the due day itself.
  for (const item of [...tasks].sort((a, b) => (a.deadline ?? "9999").localeCompare(b.deadline ?? "9999"))) {
    if (!item.deadline) break;
    const pending = [...(item.effort?.dependsOn ?? [])];
    for (let i = 0; i < pending.length && tasks.length <= 500; i++) {
      const predecessor = taskById.get(pending[i]);
      if (!predecessor || (pressure.get(predecessor.key) ?? "9999") <= item.deadline) continue;
      pressure.set(predecessor.key, item.deadline);
      pending.push(...(predecessor.effort?.dependsOn ?? []));
    }
  }
  const confirmed = dates.map((date, i) => i ? byDate.get(date.date) : snapshot.userConfirmed ?? byDate.get(date.date));
  const reservationSeen = new Set<Key>(), duplicateReservation = new Set<Key>();
  for (const [i, day] of confirmed.entries()) for (const entry of day?.commitments ?? []) {
    if (!entry.activity || !entry.activity.startsWith("task:") || (!i && entry.end <= snapshot.clock.minute)) continue;
    if (reservationSeen.has(entry.activity)) duplicateReservation.add(entry.activity);
    reservationSeen.add(entry.activity);
    reserved.set(entry.activity, day!.date);
  }
  const completed = new Set(snapshot.verified.completedTasks);
  const estimates = new Map(inputs.effort.map(entry => [entry.activity, entry]));
  const completions = new Set(state.habitCompletions.map(entry => `${entry.date}:${entry.habitId}`));
  const habitIds = new Set<number>(), duplicateHabits = new Set<number>();
  for (const habit of state.habitDefinitions) {
    if (habitIds.has(habit.id)) duplicateHabits.add(habit.id);
    habitIds.add(habit.id);
  }
  let unestimatedHabits = 0;
  const days = dates.map((date, i): Day => {
    const capacity = confirmed[i];
    if (!capacity || (capacity.minutes === null && !capacity.windows.length)) return { date: date.date, status: "unknown" };
    const clock = i ? date : snapshot.clock;
    const active = tasks.filter(item => !placements.has(item.key) && (!item.deadline || item.deadline >= date.date) &&
      (!reserved.has(item.key) || reserved.get(item.key) === date.date)).map(item => ({
        ...item, priorityDeadline: pressure.get(item.key) && pressure.get(item.key)! <= dates.at(-1)!.date
          ? pressure.get(item.key) : undefined,
      }));
    const habits: PrimeActivity[] = state.habitDefinitions.flatMap(habit => {
      if (habit.archived || duplicateHabits.has(habit.id) || !HabitEngine.isScheduledForDate(habit, date.date) ||
          completions.has(`${date.date}:${habit.id}`)) return [];
      const key = `habit:${habit.id}` as const, effort = estimates.get(key);
      if (!effort && !capacity.commitments.some(entry => entry.activity === key)) unestimatedHabits++;
      return [{ key, source: "habit", label: habit.name, rank: Number.MAX_SAFE_INTEGER, deadline: date.date, effort }];
    });
    const plan = scheduleDay({
      ...snapshot, clock, userConfirmed: capacity,
      verified: { ...snapshot.verified, completedTasks: [...completed] },
      conflicts: duplicateReservation.size ? [...snapshot.conflicts, "The same task is linked to commitments on multiple days."] : snapshot.conflicts,
      derived: { ...snapshot.derived, activities: [...active, ...habits] },
    }, mode);
    for (const { item } of plan.scheduled) if (item.source === "task") {
      placements.set(item.key, date.date);
      completed.add(Number(item.key.slice(5)));
    }
    return { date: date.date, status: "confirmed", plan };
  });
  const unscheduled = tasks.filter(item => !placements.has(item.key) && !reserved.has(item.key));
  const last = dates.at(-1)!.date;
  const missedDeadlines = tasks.filter(item => !!item.deadline && item.deadline <= last && !placements.has(item.key));
  const findings: RollingPlan["findings"][number][] = [];
  if (missedDeadlines.length) findings.push({ id: "deadlines", title: "Review deadline pressure",
    detail: `${missedDeadlines.length} dated tasks have no complete plan by their deadline in the confirmed week. Check prerequisites, time, and scope.` });
  const conflicts = days.filter(entry => entry.plan?.kind === "conflicted");
  if (conflicts.length) findings.push({ id: "conflicts", title: "Review conflicting commitments",
    detail: `${conflicts.length} days have inputs that need review. Protected time and the original records remain intact.` });
  const blockers = new Set(days.flatMap(entry => entry.plan?.unscheduled.filter(item => item.reason === "dependency" || item.reason === "cycle")
    .map(item => item.item.key) ?? []));
  const blocked = unscheduled.filter(item => blockers.has(item.key));
  if (blocked.length) findings.push({ id: "prerequisites", title: "Review incomplete prerequisites",
    detail: `${blocked.length} open tasks need a prerequisite or dependency loop reviewed before they can fit.` });
  if (days.some(entry => (entry.plan?.shortfall ?? 0) > 0)) findings.push({ id: "capacity", title: "Review the work left open",
    detail: "One or more days could not fit all known work considered that day. Some work may fit on another confirmed day." });
  if (unestimatedHabits) findings.push({ id: "habit-estimates", title: "Confirm habit effort",
    detail: `${unestimatedHabits} scheduled habit occurrences have no estimate and were left unallocated.` });
  return { days, placements, reserved, unscheduled, missedDeadlines, findings, unestimatedHabits };
}

export function compareRollingPlans(previous: RollingPlan, next: RollingPlan) {
  const keys = new Set([...previous.placements.keys(), ...next.placements.keys()]);
  const changed = [...keys].filter(key => previous.placements.get(key) !== next.placements.get(key));
  const nextUnplanned = new Map(next.unscheduled.map(item => [item.key, item]));
  const oldMisses = new Set(previous.missedDeadlines.map(item => item.key));
  return { changed, deferred: changed.flatMap(key => nextUnplanned.get(key) ?? []),
    additionalDeadlinePressure: next.missedDeadlines.filter(item => !oldMisses.has(item.key)) };
}

export function simulateReducedDay(state: AtlasCanonicalState, snapshot: LifeSnapshot, inputs: PlanningInputs,
  previous: RollingPlan, date: string, minutes: number) {
  const currentDay = date === snapshot.clock.date;
  const original = (currentDay ? snapshot.userConfirmed : null) ?? inputs.futureDays?.find(day => day.date === date);
  const plan = previous.days.find(day => day.date === date)?.plan;
  if (!original || plan?.capacity === null || plan?.capacity === undefined ||
      !isInteger(minutes, 0, 1440) || minutes >= plan.capacity + plan.protectedMinutes + inputs.bufferMinutes) return null;
  const nextDay = { ...original, minutes };
  const nextInputs = currentDay ? inputs : {
    ...inputs, futureDays: inputs.futureDays?.map(day => day.date === date ? nextDay : day),
  };
  const next = buildRollingPlan(state, currentDay ? { ...snapshot, userConfirmed: nextDay } : snapshot, nextInputs);
  return { ...compareRollingPlans(previous, next), next };
}
