import test from "node:test";
import assert from "node:assert/strict";
import { buildRollingPlan, rollingDates, simulateReducedDay } from "../../src/atlas/prime/rollingPlan.ts";
import { validPlanningInputs } from "../../src/atlas/prime/planningInputs.ts";
import { primeClock } from "../../src/atlas/prime/lifeSnapshot.ts";
import { scheduleDay } from "../../src/atlas/prime/scheduler.ts";
import { clock, day, estimate, largeWorkspace, planning, snapshot, stateOf, student, task } from "./atlasPrimeFixtures.ts";

const dates = rollingDates(clock.date);
const future = (offset: number, minutes: number) => day({ date: dates[offset].date, minutes });
const roll = (tasks = [task(1), task(2)], inputs = planning()) => {
  const state = stateOf({ tasks });
  return buildRollingPlan(state, snapshot(state, inputs), inputs);
};

test("empty workspace and unconfirmed dates do not fabricate appointments", () => {
  const result = roll([], planning({ day: null }));
  assert.equal(result.days.length, 7);
  assert.ok(result.days.every(entry => entry.status === "unknown" && !entry.plan));
  assert.equal(result.placements.size, 0);
});

test("each day uses its own confirmed budget with unknown dates skipped", () => {
  const result = roll([task(1), task(2)], planning({ day: day({ minutes: 45 }),
    futureDays: [future(3, 120)], effort: [estimate(1, 40), estimate(2, 100)] }));
  assert.equal(result.placements.get("task:1"), dates[0].date);
  assert.equal(result.placements.get("task:2"), dates[3].date);
  assert.equal(result.days[1].status, "unknown");
  assert.equal(result.days[3].plan?.remaining, 20);
  assert.equal(result.days[0].plan?.scheduled[0].sessions.length, 0);
});

test("dependencies spanning days only advance after the prerequisite was fully scheduled", () => {
  const work = [task(1, { dueDate: dates[2].date }), task(2)];
  const effort = [estimate(1, 45, { dependsOn: [2] }), estimate(2, 60)];
  const result = roll(work, planning({ day: day({ minutes: 60 }), futureDays: [future(2, 45)], effort }));
  assert.equal(result.placements.get("task:2"), dates[0].date);
  assert.equal(result.placements.get("task:1"), dates[2].date);
  const blocked = roll([{ ...work[0] }, { ...work[1] }], planning({ day: day({ minutes: 59 }), futureDays: [future(2, 45)], effort }));
  assert.equal(blocked.placements.size, 0);
  assert.equal(blocked.days[2].plan?.unscheduled.find(item => item.item.key === "task:1")?.reason, "dependency");
});

test("an earlier rolling deadline takes precedence and a confirmed later slot cannot rescue a missed deadline", () => {
  const work = [task(1, { dueDate: dates[3].date, priority: "high" }), task(2, { dueDate: dates[1].date })];
  const result = roll(work, planning({ day: day({ minutes: 40 }), futureDays: [future(4, 120)],
    effort: [estimate(1, 40), estimate(2, 40)] }));
  assert.equal(result.placements.get("task:2"), dates[0].date);
  assert.equal(result.placements.get("task:1"), undefined);
  assert.deepEqual(result.missedDeadlines.map(item => item.key), ["task:1"]);
});

test("preference influences selection only when explicitly enabled and reset restores default", () => {
  const work = [task(1, { priority: "high" }), task(2), task(3)];
  const before = planning({ day: day({ minutes: 60 }), effort: [estimate(1, 60), estimate(2, 30), estimate(3, 30)] });
  const baseline = roll(work, before);
  const choice = { order: "shorter-first" as const, enabled: true };
  assert.deepEqual([...baseline.placements.keys()], ["task:1"]);
  assert.deepEqual([...roll(work, { ...before, orderPreference: choice }).placements.keys()], ["task:2", "task:3"]);
  assert.deepEqual(roll(work, { ...before, orderPreference: { ...choice, enabled: false } }), baseline);
  const { orderPreference: former, ...reset } = { ...before, orderPreference: choice };
  assert.ok(former.enabled);
  assert.deepEqual(roll(work, reset), baseline);
});

test("preview or dismissal does not learn, mutate work, or override a deadline", () => {
  const state = stateOf({ tasks: [task(1, { dueDate: clock.date }), task(2)] });
  const inputs = planning({ day: day({ minutes: 60 }), effort: [estimate(1, 60), estimate(2, 20)] });
  const life = snapshot(state, inputs), copy = structuredClone({ state, inputs });
  assert.deepEqual([...buildRollingPlan(state, life, inputs, "shorter-first").placements.keys()], ["task:1"]);
  assert.equal(inputs.orderPreference, undefined);
  assert.deepEqual({ state, inputs }, copy);
});

test("protected time across days is respected and cannot produce a duplicate allocation", () => {
  const work = [task(1), task(2)];
  const commitment = { label: "Protected project", start: 540, end: 600, kind: "protected" as const, activity: "task:1" as const };
  const protectedDay = { ...future(1, 120), windows: [{ start: 510, end: 660 }], commitments: [commitment] };
  const inputs = planning({ day: day({ minutes: 30 }), futureDays: [protectedDay],
    effort: [estimate(1, 30), estimate(2, 55)] });
  const result = roll(work, inputs);
  assert.equal(result.placements.has("task:1"), false);
  assert.equal(result.reserved.get("task:1"), dates[1].date);
  assert.ok(result.days[1].plan?.scheduled.every(entry => entry.sessions.every(slot => slot.start >= 600 || slot.end <= 540)));
  const conflict = roll(work, { ...inputs, day: day({ commitments: [commitment] }) });
  assert.equal(conflict.days[1].plan?.kind, "conflicted");
});

test("capacity changes and competing goals produce bounded findings without changing the prior plan", () => {
  const state = student(), inputs = planning({ effort: [estimate(1, 90), estimate(2, 60), estimate(4, 40)] });
  const before = buildRollingPlan(state, snapshot(state, inputs), inputs);
  const reduced = { ...inputs, day: day({ minutes: 55 }), futureDays: [future(1, 70)] };
  const after = buildRollingPlan(state, snapshot(state, reduced), reduced);
  assert.ok(before.placements.has("task:1"));
  assert.ok(!after.placements.has("task:1") && after.placements.get("task:2") === dates[1].date);
  assert.ok(after.findings.some(finding => finding.id === "deadlines"));
  assert.equal(new Set(after.findings.map(finding => finding.id)).size, after.findings.length);
});

test("a future capacity simulation reports newly missed deadlines without modifying the confirmed reservation", () => {
  const activity = task(1, { dueDate: dates[1].date });
  const state = stateOf({ tasks: [activity] });
  const when = { ...future(1, 100), commitments: [
    { label: "Protected lab", start: 600, end: 635, kind: "protected" as const, activity: null },
  ] };
  const inputs = planning({ day: null, effort: [estimate(1, 60)], futureDays: [when] });
  const life = snapshot(state, inputs);
  const saved = buildRollingPlan(state, life, inputs);
  assert.equal(saved.placements.get("task:1"), dates[1].date);
  const comparison = simulateReducedDay(state, life, inputs, saved, dates[1].date, 70);
  assert.deepEqual(comparison?.additionalDeadlinePressure.map(row => row.key), ["task:1"]);
  assert.deepEqual(comparison?.deferred.map(row => row.key), ["task:1"]);
  assert.deepEqual(comparison?.next.days[1].plan?.reserved, when.commitments);
  assert.equal(inputs.futureDays?.[0].minutes, 100);
  assert.equal(simulateReducedDay(state, life, inputs, saved, dates[2].date, 20), null);
});

test("future dates can roll into today and other time zones do not supply availability", () => {
  const alternate = clock.zone === "UTC" ? "Asia/Kolkata" : "UTC";
  const inputs = planning({ day: null, futureDays: [future(0, 30), { ...future(1, 120), zone: alternate }],
    effort: [estimate(1, 20)] });
  const result = roll([task(1)], inputs);
  assert.equal(result.days[0].status, "confirmed");
  assert.equal(result.days[1].status, "unknown");
  assert.equal(result.placements.get("task:1"), clock.date);
  assert.equal(scheduleDay(snapshot(stateOf({ tasks: [task(1)] }), inputs)).kind, "ranked");
});

test("local date rollover and DST stay explicit", () => {
  const before = process.env.TZ;
  try {
    process.env.TZ = "America/New_York";
    const from = primeClock(new Date(2026, 2, 6, 18));
    const week = rollingDates(from.date);
    assert.equal(week[2].date, "2026-03-08");
    assert.equal(week[2].standardDay, false);
    assert.equal(week[3].minute, 0);
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
});

test("preference and future calendar inputs reject unknown fields, order modes and duplicate dates", () => {
  const good = planning({ futureDays: [future(1, 30)], orderPreference: { enabled: true, order: "shorter-first" } });
  assert.ok(validPlanningInputs(good));
  assert.equal(validPlanningInputs({ ...good, futureDays: [future(1, 30), future(1, 40)] }), false);
  assert.equal(validPlanningInputs({ ...good, orderPreference: { enabled: true, order: "anything", observed: true } }), false);
});

test("representative seven-day simulation remains offline, deterministic and inside all daily constraints", () => {
  const { state, inputs } = largeWorkspace();
  const days = dates.slice(1).map((_, i) => future(i + 1, { 0: 90, 1: 130, 2: 110, 3: 120, 4: 60, 5: 150 }[i]!));
  const config = { ...inputs, futureDays: days };
  const life = snapshot(state, config);
  const first = buildRollingPlan(state, life, config);
  assert.deepEqual(first, buildRollingPlan(state, life, config));
  assert.ok(first.placements.size > 8);
  assert.equal(first.placements.size + first.unscheduled.length, 500);
  for (const result of first.days) if (result.plan) {
    const plan = result.plan;
    assert.equal(plan.remaining! + plan.scheduled.reduce((sum, entry) => sum + entry.minutes + entry.breaks, 0), plan.capacity);
    for (const { item } of plan.scheduled) {
      if (item.deadline) assert.ok(result.date <= item.deadline);
      for (const dep of item.effort?.dependsOn ?? []) assert.ok(first.placements.get(`task:${dep}`)! <= result.date);
    }
  }
});
