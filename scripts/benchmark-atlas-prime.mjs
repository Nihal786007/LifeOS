import { strict as assert } from "node:assert";
import { performance } from "node:perf_hooks";
import { AtlasIntelligenceCoordinator } from "../src/atlas/coordinator/atlasIntelligenceCoordinator.ts";
import { buildLifeSnapshot } from "../src/atlas/prime/lifeSnapshot.ts";
import { assessGoals, compareScenario } from "../src/atlas/prime/decisionSupport.ts";
import { scheduleDay } from "../src/atlas/prime/scheduler.ts";
import { buildRollingPlan, rollingDates } from "../src/atlas/prime/rollingPlan.ts";
import { clock, estimate, largeWorkspace, planning, student } from "../tests/atlas/atlasPrimeFixtures.ts";

const coordinator = new AtlasIntelligenceCoordinator();
const percentile = (sorted, p) => +sorted[Math.ceil(sorted.length * p) - 1].toFixed(3);
function measure(action) {
  for (let i = 0; i < 15; i++) action();
  const samples = [];
  for (let i = 0; i < 100; i++) {
    const started = performance.now();
    action();
    samples.push(performance.now() - started);
  }
  samples.sort((a, b) => a - b);
  return { count: samples.length, minMs: percentile(samples, 0.01), medianMs: percentile(samples, 0.5),
    p95Ms: percentile(samples, 0.95), maxMs: percentile(samples, 1) };
}

const { state, inputs } = largeWorkspace();
const report = coordinator.createReport(state);
const life = buildLifeSnapshot(state, report, null, inputs, clock);
const baseline = scheduleDay(life);
const futureDays = rollingDates(clock.date, clock.zone).slice(1).map((day, index) => ({
  date: day.date, zone: day.zone, minutes: [90, 130, 110, 120, 60, 150][index], windows: [], commitments: [],
}));
const rollingInputs = { ...inputs, futureDays };
const rolling = buildRollingPlan(state, life, rollingInputs);
const intervals = baseline.scheduled.flatMap(item => item.sessions.map(session => ({ ...session, occupiedEnd: session.end + inputs.breakMinutes })))
  .sort((a, b) => a.start - b.start);
const violations = intervals.filter((interval, i) => (i > 0 && interval.start < intervals[i - 1].occupiedEnd) ||
  !inputs.day.windows.some(window => interval.start >= window.start && interval.occupiedEnd <= window.end) ||
  baseline.reserved.some(entry => interval.start < entry.end && interval.occupiedEnd > entry.start)).length;
assert.equal(violations, 0);
assert.equal(baseline.scheduled.reduce((n, item) => n + item.minutes + item.breaks, 0) + baseline.remaining, baseline.capacity);
assert.deepEqual(scheduleDay(life), baseline);
for (const item of rolling.days) {
  const plan = item.plan;
  assert.ok(plan && plan.kind !== "conflicted");
  assert.equal(plan.scheduled.reduce((n, entry) => n + entry.minutes + entry.breaks, 0) + plan.remaining, plan.capacity);
  const sessions = plan.scheduled.flatMap(entry => entry.sessions.map(slot => ({ ...slot, end: slot.end + inputs.breakMinutes }))).sort((a, b) => a.start - b.start);
  assert.ok(sessions.every((slot, i) => !i || slot.start >= sessions[i - 1].end));
  const confirmed = item.date === clock.date ? inputs.day : futureDays.find(day => day.date === item.date);
  assert.ok(sessions.every(slot => confirmed.windows.some(window => slot.start >= window.start && slot.end <= window.end) &&
    plan.reserved.every(reservation => slot.end <= reservation.start || slot.start >= reservation.end)));
  for (const entry of plan.scheduled) {
    assert.ok(!entry.item.deadline || item.date <= entry.item.deadline);
    for (const prerequisite of entry.item.effort?.dependsOn ?? []) {
      assert.ok(rolling.placements.get(`task:${prerequisite}`) <= item.date);
    }
  }
}
const measures = {
  previousPriorityRiskReport: measure(() => coordinator.createReport(state)),
  lifeSnapshot: measure(() => buildLifeSnapshot(state, report, null, inputs, clock)),
  schedule: measure(() => scheduleDay(life)),
  scenario: measure(() => compareScenario(life, baseline, { kind: "capacity", minutes: 240 })),
  rolling: measure(() => buildRollingPlan(state, life, rollingInputs)),
};
function retainedBytes(action) {
  if (typeof globalThis.gc !== "function") return null;
  globalThis.gc();
  const initial = process.memoryUsage().heapUsed;
  const retained = Array.from({ length: 32 }, action);
  globalThis.gc();
  const size = Math.round((process.memoryUsage().heapUsed - initial) / retained.length);
  assert.equal(retained.length, 32);
  return size;
}

const exampleState = student();
const exampleInputs = planning({ effort: [estimate(1, 120), estimate(2, 45), estimate(4, 35)] });
const exampleReport = coordinator.createReport(exampleState);
const exampleLife = buildLifeSnapshot(exampleState, exampleReport, null, exampleInputs, clock);
const example = scheduleDay(exampleLife);
const comparison = compareScenario(exampleLife, example, { kind: "capacity", minutes: 60 });
assert.equal(comparison.kind, "comparison");
// Serialized sizes are comparable estimates of the retained result payload, not process heap usage.
console.log(JSON.stringify({
  representativeWorkspace: { tasks: state.tasks.length, scheduled: baseline.scheduled.length, leftOpen: baseline.unscheduled.length,
    capacity: baseline.capacity, remaining: baseline.remaining, violations, responseBytes: Buffer.byteLength(JSON.stringify(baseline)),
    snapshotBytes: Buffer.byteLength(JSON.stringify(life)), legacyReportBytes: Buffer.byteLength(JSON.stringify(report)) },
  measured: measures,
  rolling: { days: rolling.days.length, scheduled: rolling.placements.size, remainingOpen: rolling.unscheduled.length,
    missedDatedTasks: rolling.missedDeadlines.length,
    serializedBytes: Buffer.byteLength(JSON.stringify(rolling, (_, value) => value instanceof Map ? [...value] : value)),
    additionalInputBytes: Buffer.byteLength(JSON.stringify(rollingInputs)) - Buffer.byteLength(JSON.stringify(inputs)) },
  estimatedRetainedHeapBytes: { day: retainedBytes(() => scheduleDay(life)),
    rolling: retainedBytes(() => buildRollingPlan(state, life, rollingInputs)) },
  smallExample: { existingOrder: exampleReport.priorities.rankedTasks.map(item => item.taskId),
    scheduled: example.scheduled.map(item => item.item.key), deferredAfterReduction: comparison.deferred.map(item => item.key),
    goalStatuses: assessGoals(exampleLife, example).map(item => item.status) },
}, null, 2));
