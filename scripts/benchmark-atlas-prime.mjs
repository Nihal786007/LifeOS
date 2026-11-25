import { strict as assert } from "node:assert";
import { performance } from "node:perf_hooks";
import { AtlasIntelligenceCoordinator } from "../src/atlas/coordinator/atlasIntelligenceCoordinator.ts";
import { buildLifeSnapshot } from "../src/atlas/prime/lifeSnapshot.ts";
import { assessGoals, compareScenario } from "../src/atlas/prime/decisionSupport.ts";
import { scheduleDay } from "../src/atlas/prime/scheduler.ts";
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
const intervals = baseline.scheduled.flatMap(item => item.sessions.map(session => ({ ...session, occupiedEnd: session.end + inputs.breakMinutes })))
  .sort((a, b) => a.start - b.start);
const violations = intervals.filter((interval, i) => (i > 0 && interval.start < intervals[i - 1].occupiedEnd) ||
  !inputs.day.windows.some(window => interval.start >= window.start && interval.occupiedEnd <= window.end) ||
  baseline.reserved.some(entry => interval.start < entry.end && interval.occupiedEnd > entry.start)).length;
assert.equal(violations, 0);
assert.equal(baseline.scheduled.reduce((n, item) => n + item.minutes + item.breaks, 0) + baseline.remaining, baseline.capacity);
assert.deepEqual(scheduleDay(life), baseline);
const measures = {
  previousPriorityRiskReport: measure(() => coordinator.createReport(state)),
  lifeSnapshot: measure(() => buildLifeSnapshot(state, report, null, inputs, clock)),
  schedule: measure(() => scheduleDay(life)),
  scenario: measure(() => compareScenario(life, baseline, { kind: "capacity", minutes: 240 })),
};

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
  smallExample: { existingOrder: exampleReport.priorities.rankedTasks.map(item => item.taskId),
    scheduled: example.scheduled.map(item => item.item.key), deferredAfterReduction: comparison.deferred.map(item => item.key),
    goalStatuses: assessGoals(exampleLife, example).map(item => item.status) },
}, null, 2));
