import type { LifeSnapshot, PrimeActivity } from "./lifeSnapshot";
import { MAX_EFFORTS, validCapacityDay, type Commitment, type MinuteWindow } from "./planningInputs.ts";

type Key = PrimeActivity["key"];
export type ScheduleMode = "recommended" | "shorter-first" | "declared-priority";
export type UnscheduledReason = "estimate" | "deadline" | "dependency" | "cycle" | "capacity" | "delayed";
export interface ScheduledActivity {
  readonly item: PrimeActivity;
  readonly minutes: number;
  readonly breaks: number;
  readonly sessions: readonly MinuteWindow[];
}
export interface PrimeSchedule {
  readonly kind: "timed" | "budget" | "ranked" | "conflicted";
  readonly order: readonly PrimeActivity[];
  readonly reserved: readonly Commitment[];
  readonly scheduled: readonly ScheduledActivity[];
  readonly unscheduled: readonly { item: PrimeActivity; reason: UnscheduledReason }[];
  readonly errors: readonly string[];
  readonly capacity: number | null;
  readonly protectedMinutes: number;
  readonly remaining: number | null;
  readonly shortfall: number | null;
  readonly knownDemand: number;
}

const minutes = ({ start, end }: MinuteWindow) => end - start;
const compareText = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const deadlineOrLast = (activity: PrimeActivity) => activity.deadline ?? "9999-12-31";
export const MIN_SPLIT = 15;

function intersection(a: MinuteWindow, b: MinuteWindow): MinuteWindow | undefined {
  const start = Math.max(a.start, b.start), end = Math.min(a.end, b.end);
  return start < end ? { start, end } : undefined;
}
function union(windows: readonly MinuteWindow[]): MinuteWindow[] {
  const merged: MinuteWindow[] = [];
  for (const window of [...windows].sort((a, b) => a.start - b.start || a.end - b.end)) {
    const last = merged.at(-1);
    if (last && window.start <= last.end) merged[merged.length - 1] = { start: last.start, end: Math.max(last.end, window.end) };
    else merged.push(window);
  }
  return merged;
}
function subtract(windows: readonly MinuteWindow[], removals: readonly MinuteWindow[]) {
  let free = [...windows];
  for (const removal of removals) free = free.flatMap(window => {
    const cut = intersection(window, removal);
    if (!cut) return [window];
    return [
      ...(cut.start > window.start ? [{ start: window.start, end: cut.start }] : []),
      ...(cut.end < window.end ? [{ start: cut.end, end: window.end }] : []),
    ];
  });
  return free;
}

function graph(activities: readonly PrimeActivity[], completed: ReadonlySet<number>) {
  const items = new Map(activities.map(item => [item.key, item]));
  const dependencies = new Map<Key, Key[]>();
  const children = new Map<Key, Key[]>();
  const pending = new Map<Key, number>();
  for (const item of activities) {
    const deps = (item.effort?.dependsOn ?? []).filter(id => !completed.has(id)).map(id => `task:${id}` as const);
    dependencies.set(item.key, deps);
    const present = deps.filter(key => items.has(key));
    pending.set(item.key, present.length);
    for (const key of present) {
      const dependents = children.get(key) ?? [];
      dependents.push(item.key);
      children.set(key, dependents);
    }
  }
  const ready = activities.filter(item => pending.get(item.key) === 0);
  const topological: PrimeActivity[] = [];
  for (let i = 0; i < ready.length; i++) {
    const item = ready[i];
    topological.push(item);
    for (const child of children.get(item.key) ?? []) {
      const remaining = pending.get(child)! - 1;
      pending.set(child, remaining);
      if (!remaining) ready.push(items.get(child)!);
    }
  }
  const urgent = new Map(activities.map(item => [item.key, item.priorityDeadline ?? deadlineOrLast(item)]));
  for (const item of topological.reverse()) {
    for (const dep of dependencies.get(item.key) ?? []) {
      if (items.has(dep) && urgent.get(item.key)! < urgent.get(dep)!) urgent.set(dep, urgent.get(item.key)!);
    }
  }
  return { dependencies, cycles: new Set(activities.filter(item => pending.get(item.key)! > 0).map(item => item.key)), urgent };
}

function allocate(item: PrimeActivity, windows: readonly MinuteWindow[], earliest: number, budget: number, breakMinutes: number) {
  const effort = item.effort!;
  const minimum = effort.split ? Math.min(MIN_SPLIT, effort.maximum) : effort.maximum;
  let remaining = effort.maximum, used = 0;
  const sessions: MinuteWindow[] = [], occupied: MinuteWindow[] = [];
  for (const window of windows) {
    const start = Math.max(earliest, window.start);
    const usable = Math.min(window.end - start, budget - used) - breakMinutes;
    if (usable < minimum) continue;
    let length = Math.min(remaining, usable);
    // Leave a usable final session when this gap is too small to finish.
    if (remaining > length && remaining - length < minimum) length = remaining - minimum;
    if (length < minimum) continue;
    const end = start + length;
    sessions.push({ start, end });
    const finish = end + breakMinutes;
    occupied.push({ start, end: finish });
    used += length + breakMinutes;
    remaining -= length;
    if (!remaining) return { sessions, occupied, used, finish };
  }
  return null;
}

/** Bounded greedy planner. Reserve only complete work at its estimated upper bound. */
export function scheduleDay(snapshot: LifeSnapshot, mode: ScheduleMode = "recommended"): PrimeSchedule {
  const { clock, userConfirmed: day, estimates } = snapshot;
  const activities = snapshot.derived.activities;
  const errors = [...snapshot.conflicts];
  const base = { reserved: [] as Commitment[], scheduled: [], unscheduled: [], errors,
    capacity: null, remaining: null, shortfall: null, knownDemand: 0, protectedMinutes: 0 };
  const ranked = [...activities].sort((a, b) => a.rank - b.rank || compareText(a.key, b.key));
  if (activities.length > MAX_EFFORTS) return { ...base, kind: "conflicted", order: ranked };
  if (new Set(activities.map(item => item.key)).size !== activities.length) errors.push("Some work has conflicting identities.");
  if (day && (!validCapacityDay(day) || day.date !== clock.date || day.zone !== clock.zone)) {
    errors.push("Review the planning date, time zone and the entered windows.");
  }
  if (day && !clock.standardDay && (day.windows.length || day.commitments.length)) {
    errors.push("This local date has a clock change. Use only an untimed budget after accounting for commitments yourself.");
  }
  const reserved = (day?.commitments ?? []).filter(item => item.end > clock.minute)
    .sort((a, b) => a.start - b.start || a.end - b.end);
  if (reserved.some((item, i) => i > 0 && item.start < reserved[i - 1].end)) {
    errors.push("Two confirmed commitments overlap. Review their times before scheduling.");
  }
  if (errors.length) return { ...base, reserved, kind: "conflicted", order: ranked };
  if (!day || (day.minutes === null && !day.windows.length)) return { ...base, reserved, kind: "ranked", order: ranked };

  const currentDay = { start: clock.minute, end: 1440 };
  const timed = day.windows.length > 0;
  const hours = union(day.windows.flatMap(window => intersection(window, currentDay) ?? []));
  const blocked = union(reserved.flatMap(entry => intersection(entry, currentDay) ?? []));
  const windowMinutes = hours.reduce((sum, window) => sum + minutes(window), 0);
  let free = subtract(hours, blocked);
  const freeMinutes = free.reduce((sum, window) => sum + minutes(window), 0);
  const protectedMinutes = timed ? windowMinutes - freeMinutes : blocked.reduce((sum, window) => sum + minutes(window), 0);
  const declared = day.minutes ?? windowMinutes;
  const gross = timed ? Math.min(declared, windowMinutes) : declared;
  const capacity = Math.max(0, gross - protectedMinutes - estimates.bufferMinutes);
  const represented = new Set<Key>(reserved.flatMap(item => item.activity ?? []));
  const candidates = ranked.filter(item => !represented.has(item.key));
  const { dependencies, cycles, urgent } = graph(candidates, new Set(snapshot.verified.completedTasks));
  const priorityBand = { high: 0, medium: 1, low: 2 };
  const today = (item: PrimeActivity) => item.priorityDeadline !== undefined || urgent.get(item.key)! <= clock.date;
  const ordered = [...candidates].sort((a, b) =>
    Number(today(b)) - Number(today(a)) ||
    (today(a) ? compareText(urgent.get(a.key)!, urgent.get(b.key)!) : 0) ||
    (mode === "shorter-first" ? (a.effort?.maximum ?? Infinity) - (b.effort?.maximum ?? Infinity) || 0 : 0) ||
    (mode === "declared-priority" ? priorityBand[a.priority ?? "medium"] - priorityBand[b.priority ?? "medium"] : 0) ||
    a.rank - b.rank ||
    priorityBand[a.priority ?? "medium"] - priorityBand[b.priority ?? "medium"] ||
    compareText(deadlineOrLast(a), deadlineOrLast(b)) || compareText(a.key, b.key));
  const waiting = new Map(ordered.map(item => [item.key, item]));
  const done = new Map<Key, number>();
  const failures = new Map<Key, UnscheduledReason>();
  const scheduled: ScheduledActivity[] = [];
  let remaining = capacity;
  for (const item of ordered) {
    if (cycles.has(item.key)) { failures.set(item.key, "cycle"); waiting.delete(item.key); }
  }
  while (waiting.size) {
    const next = ordered.find(item => waiting.has(item.key) && !dependencies.get(item.key)?.some(key => waiting.has(key)));
    if (!next) throw Error("Planner dependency order invariant failed");
    waiting.delete(next.key);
    const deps = dependencies.get(next.key) ?? [];
    const earliest = Math.max(clock.minute, next.earliestMinute ?? 0, ...deps.map(key => done.get(key) ?? 0));
    const required = (next.effort?.maximum ?? 0) + estimates.breakMinutes;
    const reason = next.deadlineUnknown ? "deadline" : !next.effort ? "estimate" :
      deps.some(key => !done.has(key)) ? "dependency" :
      !timed && next.earliestMinute !== undefined ? "delayed" : required > remaining ? "capacity" : undefined;
    if (reason) { failures.set(next.key, reason); continue; }
    const placement = timed ? allocate(next, free, earliest, remaining, estimates.breakMinutes) : null;
    if (timed && !placement) { failures.set(next.key, "capacity"); continue; }
    if (placement) free = subtract(free, placement.occupied);
    remaining -= placement?.used ?? required;
    done.set(next.key, placement?.finish ?? 0);
    scheduled.push({ item: next, minutes: next.effort!.maximum,
      breaks: (placement?.used ?? required) - next.effort!.maximum, sessions: placement?.sessions ?? [] });
  }
  const knownDemand = candidates.reduce((sum, item) => sum + (item.effort ? item.effort.maximum + estimates.breakMinutes : 0), 0);
  return { kind: timed ? "timed" : "budget", order: ordered, reserved, scheduled, capacity, remaining, knownDemand,
    errors, protectedMinutes, shortfall: Math.max(0, knownDemand - capacity),
    unscheduled: ordered.flatMap(item => { const reason = failures.get(item.key); return reason ? [{ item, reason }] : []; }) };
}
