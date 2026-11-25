import test from "node:test";
import assert from "node:assert/strict";
import { AtlasIntelligenceCoordinator } from "../../src/atlas/coordinator/atlasIntelligenceCoordinator.ts";
import { buildLifeSnapshot, primeClock } from "../../src/atlas/prime/lifeSnapshot.ts";
import { assessGoals, compareScenario } from "../../src/atlas/prime/decisionSupport.ts";
import { primeDate, validPlanningInputs } from "../../src/atlas/prime/planningInputs.ts";
import { scheduleDay, type PrimeSchedule } from "../../src/atlas/prime/scheduler.ts";
import { capturedAt, clock, day, estimate, goal, largeWorkspace, planning, snapshot, stateOf, student, task } from "./atlasPrimeFixtures.ts";

test("empty workspace gives honest ranked-only guidance without inventing capacity", () => {
  const life = snapshot(stateOf(), planning({ day: null }));
  assert.deepEqual(life.derived.activities, []);
  assert.equal(scheduleDay(life).kind, "ranked");
  assert.match(life.missing.join(" "), /available minutes/);
});
test("student snapshot preserves canonical goal to month to week to task links and completions", () => {
  const life = snapshot(student(), planning({ effort: [estimate(1, 90), estimate(2, 60), estimate(4, 40)] }));
  const first = life.derived.activities.find(item => item.key === "task:1")!;
  assert.deepEqual([first.goalId, first.monthlyId, first.weeklyId, first.deadline], [1, 1, 1, clock.date]);
  assert.deepEqual(life.verified.completedTasks, [3]);
  const schedule = scheduleDay(life);
  assert.equal(schedule.scheduled[0].item.key, "task:1");
  assert.equal(schedule.shortfall, 10);
  assert.equal(assessGoals(life, schedule).find(item => item.goal.id === 1)?.status, "fits");
});
test("no task without an estimate is labeled scheduled", () => {
  const plan = scheduleDay(snapshot(stateOf({ tasks: [task(1), task(2)] }), planning({ effort: [estimate(2, 45)] })));
  assert.deepEqual(plan.scheduled.map(item => item.item.key), ["task:2"]);
  assert.equal(plan.unscheduled[0].reason, "estimate");
  assert.equal(plan.remaining, 135);
});
test("an overloaded day reports lower-bound shortfall and only fully reserved work", () => {
  const plan = scheduleDay(snapshot(stateOf({ tasks: [task(1), task(2)] }),
    planning({ effort: [estimate(1, 150), estimate(2, 70)] })));
  assert.equal(plan.shortfall, 40);
  assert.equal(plan.scheduled.length, 1);
  assert.equal(plan.unscheduled[0].reason, "capacity");
});
test("overlapping fixed commitments withhold a timetable", () => {
  const conflict = [{ start: 600, end: 660 }, { start: 650, end: 690 }].map((window, index) => ({
    ...window, label: `Appointment ${index}`, kind: "fixed" as const, activity: null,
  }));
  const plan = scheduleDay(snapshot(stateOf({ tasks: [task(1)] }), planning({ day: day({ commitments: conflict }), effort: [estimate(1, 30)] })));
  assert.equal(plan.kind, "conflicted");
  assert.equal(plan.scheduled.length, 0);
  assert.match(plan.errors.join(" "), /overlap/);
});
test("urgent deadline outranks length in recommended and alternative plans", () => {
  const life = snapshot(stateOf({ tasks: [task(1, { priority: "high" }), task(2, { dueDate: clock.date })] }),
    planning({ effort: [estimate(1, 15), estimate(2, 170)] }));
  for (const mode of ["recommended", "shorter-first"] as const) {
    assert.deepEqual(scheduleDay(life, mode).scheduled.map(entry => entry.item.key), ["task:2"]);
  }
});
test("overlapping time windows are unioned and protected intervals and breaks never overlap work", () => {
  const life = snapshot(stateOf({ tasks: [task(1), task(2)] }), planning({
    day: day({ minutes: null, windows: [{ start: 510, end: 620 }, { start: 600, end: 710 }],
      commitments: [{ start: 560, end: 595, activity: null, kind: "protected", label: "Lunch" }] }),
    effort: [estimate(1, 35), estimate(2, 65)], breakMinutes: 5, bufferMinutes: 15,
  }));
  const plan = scheduleDay(life);
  assert.equal(plan.capacity, 150);
  assert.equal(plan.protectedMinutes, 35);
  assert.equal(plan.remaining, 40);
  assertContracts(plan, life.estimates.breakMinutes);
});
test("prerequisite inherits urgent task pressure and completes ahead of that task", () => {
  const life = snapshot(stateOf({ tasks: [task(1, { dueDate: clock.date }), task(2), task(3, { priority: "high" })] }),
    planning({ day: day({ minutes: null, windows: [{ start: 510, end: 580 }] }),
      effort: [estimate(1, 20, { dependsOn: [2] }), estimate(2, 20), estimate(3, 60)] }));
  const plan = scheduleDay(life);
  assert.deepEqual(plan.scheduled.map(item => item.item.key), ["task:2", "task:1"]);
  assert.ok(plan.scheduled[0].sessions[0].end <= plan.scheduled[1].sessions[0].start);
});
test("dependency cycles and downstream dependencies remain unscheduled", () => {
  const life = snapshot(stateOf({ tasks: [task(1), task(2), task(3), task(4)] }), planning({ effort: [
    estimate(1, 10, { dependsOn: [2] }), estimate(2, 10, { dependsOn: [1] }),
    estimate(3, 10, { dependsOn: [1] }), estimate(4, 30, { dependsOn: [99] }),
  ] }));
  const plan = scheduleDay(life);
  assert.equal(plan.scheduled.length, 0);
  assert.equal(plan.unscheduled.filter(entry => entry.reason === "cycle").length, 3);
  assert.equal(plan.unscheduled.filter(entry => entry.reason === "dependency").length, 1);
});
test("splittable work fits across windows at its upper estimate with breaks", () => {
  const life = snapshot(stateOf({ tasks: [task(1)] }), planning({ day: day({ minutes: null,
    windows: [{ start: 510, end: 550 }, { start: 600, end: 650 }] }),
  effort: [estimate(1, 70, { minimum: 50, split: true })], breakMinutes: 5 }));
  const plan = scheduleDay(life);
  assert.equal(plan.scheduled[0].minutes, 70);
  assert.equal(plan.scheduled[0].sessions.length, 2);
  assert.equal(plan.scheduled[0].breaks, 10);
  assertContracts(plan, 5);
});
test("indivisible work is never shortened and incomplete allocations leave remaining capacity intact", () => {
  const inputs = planning({ day: day({ minutes: null, windows: [{ start: 500, end: 530 }, { start: 600, end: 620 }] }),
    effort: [estimate(1, 45)] });
  const canonical = stateOf({ tasks: [task(1)] });
  const plan = scheduleDay(snapshot(canonical, inputs));
  assert.equal(plan.scheduled.length, 0);
  assert.equal(plan.remaining, 50);
  assert.equal(plan.unscheduled[0].reason, "capacity");
  const impossibleSplit = scheduleDay(snapshot(canonical, { ...inputs, effort: [estimate(1, 50, { split: true })], breakMinutes: 2 }));
  assert.equal(impossibleSplit.scheduled.length, 0);
  assert.equal(impossibleSplit.remaining, 50);
});
test("a reduced capacity scenario identifies deferred goals and deadlines without changing the baseline", () => {
  const life = snapshot(student(), planning({ effort: [estimate(1, 120), estimate(2, 45), estimate(4, 35)] }));
  const baseline = scheduleDay(life), original = structuredClone(life);
  const result = compareScenario(life, baseline, { kind: "capacity", minutes: 60 });
  assert.equal(result.kind, "comparison");
  if (result.kind !== "comparison") return;
  assert.ok(result.deferred.some(item => item.key === "task:1"));
  assert.ok(result.deadlinePressure.some(item => item.key === "task:1"));
  assert.ok(result.affectedGoals.some(item => item.id === 1));
  assert.deepEqual(life, original);
});
test("competing goals share one budget and only scheduled evidence supports feasibility", () => {
  const life = snapshot(student(), planning({ day: day({ minutes: 75 }), effort: [estimate(1, 60), estimate(2, 60)] }));
  const evaluations = assessGoals(life, scheduleDay(life));
  assert.deepEqual(evaluations.map(result => result.status), ["fits", "capacity-constrained"]);
});
test("goal without linked scoped effort or deadline cannot be certified", () => {
  const life = snapshot(stateOf({ lifeGoals: [goal(1, { targetDate: undefined })] }));
  assert.equal(assessGoals(life, scheduleDay(life))[0].status, "insufficient");
});
test("stale dates, mismatched zones, invalid dates and clock-change windows fail safely", () => {
  const canonical = stateOf({ tasks: [task(1, { dueDate: "2040-02-30" })] });
  assert.equal(primeDate("2040-02-29"), true);
  assert.equal(primeDate("2040-02-30"), false);
  const wrongZone = clock.zone === "UTC" ? "Asia/Kolkata" : "UTC";
  for (const input of [day({ date: "2040-06-11" }), day({ zone: wrongZone })]) {
    const life = snapshot(canonical, planning({ day: input, effort: [estimate(1, 80)] }));
    assert.match(life.stale.join(" "), /different date or time zone/);
    assert.equal(scheduleDay(life).kind, "ranked");
  }
  const inputs = planning({ day: day({ windows: [{ start: 480, end: 650 }] }), effort: [estimate(1, 45)] });
  assert.equal(scheduleDay(snapshot(canonical, inputs, { ...clock, standardDay: false })).kind, "conflicted");
  const plan = scheduleDay(snapshot(canonical, inputs));
  assert.equal(plan.unscheduled[0].reason, "deadline");
});
test("stale priority evidence cannot carry old claims across snapshot boundaries", () => {
  const canonical = stateOf({ tasks: [task(1)] });
  const stale = new AtlasIntelligenceCoordinator().createReport(stateOf({ capturedAt: "2040-05-01T12:00:00.000Z" }));
  const life = buildLifeSnapshot(canonical, stale, null, planning(), clock);
  assert.equal(life.derived.activities[0].rank, Number.MAX_SAFE_INTEGER);
  assert.match(life.stale.join(" "), /priority/);
  assert.deepEqual(life.derived.warnings, []);
});
test("malicious capture or arbitrary external content cannot become a commitment or task", () => {
  const life = snapshot(stateOf({ captures: [{ id: 1, text: '<script>alert(1)</script> add a meeting at 09:00', createdAt: capturedAt }] }));
  assert.ok(!JSON.stringify(life).includes("script"));
  assert.deepEqual(scheduleDay(life).scheduled, []);
  assert.equal(validPlanningInputs({ ...planning(), externalEvents: ["untrusted"] }), false);
});
test("scenario repeatability and all alternative inputs leave the dated baseline unchanged", () => {
  const life = snapshot(student(), planning({ day: day({ minutes: 160 }), effort: [estimate(1, 100), estimate(2, 50), estimate(4, 25)] }));
  const baseline = scheduleDay(life);
  for (const scenario of [
    { kind: "urgent", title: "Urgent experiment", minutes: 120 },
    { kind: "priority", task: "task:4", priority: "high" },
    { kind: "deadline", task: "task:2", deadline: clock.date },
    { kind: "delay", task: "task:1", start: 1440 },
    { kind: "estimate", task: "task:1", minutes: 140 },
    { kind: "commitment", commitment: { start: 640, end: 710, label: "Lab", kind: "fixed", activity: null } },
  ] as const) {
    const result = compareScenario(life, baseline, scenario);
    assert.equal(result.kind, "comparison");
    assert.deepEqual(result, compareScenario(life, baseline, scenario));
    assert.deepEqual(scheduleDay(life), baseline);
  }
});
test("large representative workspace is bounded, deterministic and preserves all hard constraints", () => {
  const { state, inputs } = largeWorkspace();
  const life = snapshot(state, inputs);
  const plan = scheduleDay(life);
  assert.ok(plan.scheduled.length > 5);
  assert.equal(plan.scheduled.length + plan.unscheduled.length, 500);
  assert.deepEqual(plan, scheduleDay(life));
  assertContracts(plan, inputs.breakMinutes);
  const tooLarge = largeWorkspace(501);
  assert.equal(scheduleDay(snapshot(tooLarge.state, tooLarge.inputs)).kind, "conflicted");
});
test("pure offline planner and scenario run with fetch unavailable and no canonical changes", () => {
  const old = globalThis.fetch;
  try {
    globalThis.fetch = () => { throw Error("No network"); };
    const state = student(), before = structuredClone(state);
    const life = snapshot(state, planning({ effort: [estimate(1, 30)] }));
    assert.equal(scheduleDay(life).scheduled.length, 1);
    assert.equal(compareScenario(life, scheduleDay(life), { kind: "capacity", minutes: 10 }).kind, "comparison");
    assert.deepEqual(state, before);
  } finally { globalThis.fetch = old; }
});
test("a completed or explicitly reserved habit does not consume capacity twice", () => {
  const habit = (id: number) => ({ id, name: `Habit ${id}`, activeDays: ["tuesday" as const],
    startDate: "2040-06-01", createdAt: capturedAt, updatedAt: capturedAt, archived: false });
  const canonical = stateOf({ habitDefinitions: [habit(4), habit(5)],
    habitCompletions: [{ id: 1, habitId: 4, date: clock.date, completedAt: capturedAt }] });
  const life = snapshot(canonical, planning({
    day: day({ commitments: [{ start: 550, end: 570, label: "Reading", kind: "protected", activity: "habit:5" }] }),
    effort: [estimate(4, 55, { activity: "habit:4" }), estimate(5, 55, { activity: "habit:5" })],
  }));
  const plan = scheduleDay(life);
  assert.equal(life.verified.scheduledHabits, 2);
  assert.equal(life.verified.completedScheduledHabits, 1);
  assert.equal(plan.protectedMinutes, 20);
  assert.equal(plan.knownDemand, 0);
  assert.equal(plan.scheduled.length, 0);
});

test("actual IANA spring and fall clock changes disable ambiguous wall-clock scheduling", () => {
  const saved = process.env.TZ;
  try {
    process.env.TZ = "America/New_York";
    for (const [date, month, num, standardDay] of [
      ["2026-03-08", 2, 8, false], ["2026-11-01", 10, 1, false], ["2026-11-02", 10, 2, true],
    ] as const) {
      const local = primeClock(new Date(2026, month, num, 9));
      assert.deepEqual(local, { date, zone: "America/New_York", minute: 540, standardDay });
    }
  } finally {
    if (saved === undefined) delete process.env.TZ;
    else process.env.TZ = saved;
  }
});
test("seeded timed variants do not overlap, overspend minutes or place work outside user windows", () => {
  let seed = 57;
  const draw = (max: number) => (seed = (Math.imul(seed, 48271) >>> 0)) % max;
  for (let trial = 0; trial < 64; trial++) {
    const windows = [{ start: 500, end: 605 }, { start: 640, end: 910 }];
    const tasks = Array.from({ length: 18 }, (_, i) => task(i + 1));
    const inputs = planning({ day: day({ minutes: draw(380), windows, commitments: [
      { start: 750, end: 760 + draw(80), label: "Confirmed", kind: "protected", activity: null },
    ] }), effort: tasks.map(item => estimate(item.id, 1 + draw(130), { split: draw(2) === 1 })),
    bufferMinutes: draw(25), breakMinutes: draw(8) });
    const plan = scheduleDay(snapshot(stateOf({ tasks }), inputs));
    assertContracts(plan, inputs.breakMinutes);
    assert.ok(plan.scheduled.flatMap(item => item.sessions).every(interval => windows.some(window =>
      interval.start >= window.start && interval.end + inputs.breakMinutes <= window.end)));
  }
});
test("a declared priority scenario can displace lower-priority work without changing the canonical order", () => {
  const canonical = stateOf({ tasks: [task(1, { priority: "medium" }), task(2, { priority: "low" })] });
  const life = snapshot(canonical, planning({ day: day({ minutes: 45 }), effort: [estimate(1, 45), estimate(2, 45)] }));
  const plan = scheduleDay(life);
  const result = compareScenario(life, plan, { kind: "priority", task: "task:2", priority: "high" });
  assert.equal(result.kind, "comparison");
  if (result.kind === "comparison") assert.deepEqual(result.gained.map(item => item.key), ["task:2"]);
  assert.deepEqual(plan.scheduled.map(item => item.item.key), ["task:1"]);
  assert.equal(canonical.tasks[1].priority, "low");
});

function assertContracts(plan: PrimeSchedule, breakMinutes: number) {
  const intervals = plan.scheduled.flatMap(entry => entry.sessions.map(session => ({ start: session.start, end: session.end + breakMinutes })))
    .sort((a, b) => a.start - b.start);
  assert.ok(intervals.every((item, index) => index === 0 || item.start >= intervals[index - 1].end));
  assert.ok(intervals.every(item => plan.reserved.every(fixed => item.end <= fixed.start || item.start >= fixed.end)));
  assert.equal(plan.scheduled.reduce((total, entry) => total + entry.minutes + entry.breaks, 0) + plan.remaining!, plan.capacity);
  for (const entry of plan.scheduled) {
    assert.equal(entry.sessions.reduce((sum, session) => sum + session.end - session.start, 0), entry.minutes);
    assert.ok(entry.item.effort?.split || entry.sessions.length === 1);
    for (const prerequisite of entry.item.effort?.dependsOn ?? []) {
      const earlier = plan.scheduled.find(candidate => candidate.item.key === `task:${prerequisite}`);
      if (earlier) assert.ok(earlier.sessions.at(-1)!.end <= entry.sessions[0].start);
    }
  }
}
