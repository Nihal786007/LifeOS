import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import type { ComponentType } from "react";
import { createLocalDataServices } from "../../src/data/local/createLocalDataServices.ts";
import { ExecutionHistoryService } from "../../src/services/ExecutionHistoryService.ts";
import { workspaceKey } from "../../src/workspace/workspaceIdentity.ts";
import { indexedFixture, localA, localB } from "../data/localIndexedDBFixtures.ts";
import { deferred, mountWorkspace } from "./workspaceHarness.ts";
import type { LocalApplicationFixture } from "./localApplicationFixture";

type Inspection = Parameters<Parameters<typeof LocalApplicationFixture>[0]["inspect"]>[0];
type Bundle = ReturnType<typeof createLocalDataServices>;
type Harness = Awaited<ReturnType<typeof mountWorkspace>>;

// Bounded native request/event turns, not wall-clock sleeps or a fake persistence acknowledgement.
async function until(h: Harness, predicate: () => boolean) {
  for (let turn = 0; turn < 100; turn++) {
    if (predicate()) return;
    await h.flush(() => new Promise<void>(resolve => setImmediate(resolve)));
  }
  assert.ok(predicate(), "Synthetic native request barrier did not settle");
}
async function setup(t: TestContext, strict = false) {
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 10, 23, 8) });
  const f = indexedFixture(t); const h = await mountWorkspace(strict);
  const bundles: Bundle[] = [];
  const make = (owner = localA) => { const b = createLocalDataServices(owner, { factory: f.factory, channelFactory: null }); bundles.push(b); return b; };
  t.after(async () => { await h.close(); for (const b of bundles) b.close(); });
  let inspected: Inspection | undefined;
  const Fixture = h.load("tests/workspace/localApplicationFixture.tsx").LocalApplicationFixture as ComponentType<Parameters<typeof LocalApplicationFixture>[0]>;
  const ui = () => createElement(Fixture, { inspect: value => { inspected = value; } });
  const render = async (b: Bundle, owner = localA) => {
    inspected = undefined; await h.render(owner, b.services, ui());
    await until(h, () => inspected !== undefined && h.value().scope.key === workspaceKey(owner));
  };
  const inspect = () => { assert.ok(inspected); return inspected; };
  const settle = async (b: Bundle) => { await h.flush(() => b.settle()); await until(h, () => ExecutionHistoryService.getPersistenceState().phase === "hydrated"); };
  return { h, make, render, inspect, settle, read: h.flush, tick: () => t.mock.timers.tick(10) };
}

async function createPlan(p: Awaited<ReturnType<typeof setup>>, b: Bundle) {
  const { h, tick } = p;
  await h.flush(() => { assert.equal(h.value().planning.createLifeGoal({ title: "Local A goal", startDate: "2026-11-23" }).created, true); });
  await p.settle(b); tick(); const goal = (await p.read(() => b.services.planningRepository.initialize())).lifeGoals[0];
  await h.flush(() => { assert.equal(h.value().planning.createMonthlyOutcome("Local A month", 11, 2026, goal.id).created, true); });
  await p.settle(b); tick(); const month = (await p.read(() => b.services.planningRepository.initialize())).monthlyOutcomes[0];
  await h.flush(() => { assert.equal(h.value().planning.createGoalWeeklyFocus("Local A week", month.id, "2026-11-23", "2026-11-29").created, true); });
  await p.settle(b); tick(); const week = (await p.read(() => b.services.planningRepository.initialize())).weeklyFocuses[0];
  await h.flush(() => { assert.equal(h.value().planning.createTask({ title: "Local A first task", weeklyTargetId: week.id, priority: "high", dueDate: "2026-11-23" }).status, "accepted"); });
  await p.settle(b); tick();
  await h.flush(() => { assert.equal(h.value().planning.createTask({ title: "Local A second task", weeklyTargetId: week.id, priority: "low" }).status, "accepted"); });
  await p.settle(b); tick(); return { goal, month, week };
}

test("real Planning providers create the four-level local chain and reopen all canonical identities", async t => {
  const p = await setup(t); const b = p.make(); await p.render(b); const { goal, month, week } = await createPlan(p, b);
  const tasks = await p.read(() => b.services.taskRepository.readCurrent()); assert.equal(tasks.length, 2);
  assert.equal(month.goalId, goal.id); assert.equal(week.monthlyTargetId, month.id); assert.ok(tasks.every(row => row.weeklyTargetId === week.id));
  assert.match(p.h.text(), /Local A first task/); assert.equal(p.h.document.querySelectorAll('[aria-label="Task table"]').length, 1);
  await p.h.unmount(); b.close(); const reopened = p.make(); await reopened.initialize();
  assert.deepEqual(await reopened.services.taskRepository.readCurrent(), tasks);
  assert.deepEqual(await reopened.services.planningRepository.initialize(), { lifeGoals: [goal], monthlyOutcomes: [month], weeklyFocuses: [week] });
  assert.equal(p.h.networkCalls(), 0); assert.deepEqual(p.h.errors, []);
});

test("actual Task table click uses ExecutionKernel and rehydration never awards the completion twice", async t => {
  const p = await setup(t); const b = p.make(); await p.render(b); await createPlan(p, b);
  const button = p.h.document.querySelector<HTMLButtonElement>('[aria-label="Complete Local A first task"]'); assert.ok(button);
  await p.h.flush(() => button.click()); await p.settle(b);
  const rows = await p.read(() => b.services.taskRepository.readCurrent()); const history = await p.read(() => b.services.executionHistoryRepository.readCurrent());
  assert.equal(rows.find(row => row.title === "Local A first task")?.completed, true);
  assert.equal(history.filter(row => row.type === "task_completed").length, 1); assert.ok(p.h.value().xp > 0);
  const xp = p.h.value().xp; assert.equal(xp, history.reduce((sum, row) => sum + row.xpAwarded, 0));
  // Retire this root, then mount a genuinely new provider lifetime using a reopened database.
  await p.h.close(); b.close(); const reopened = p.make(); const h2 = await mountWorkspace();
  try {
    await h2.render(localA, reopened.services); await until(h2, () => { try { return h2.value().xp === xp; } catch { return false; } });
    assert.equal(h2.value().xp, xp); assert.deepEqual(await h2.flush(() => reopened.services.executionHistoryRepository.readCurrent()), history);
    assert.deepEqual(await h2.flush(() => reopened.services.taskRepository.readCurrent()), rows); assert.equal(h2.networkCalls(), 0); assert.deepEqual(h2.errors, []);
  } finally { await h2.close(); }
});

test("real Habit execution and calendar retain a synthetic completion after reopening", async t => {
  const p = await setup(t); const b = p.make(); await p.render(b);
  await p.h.flush(() => p.h.value().habits.createHabit({ name: "Local A habit", activeDays: ["monday"], startDate: "2026-11-23" }));
  await p.settle(b); p.tick(); const id = (await p.read(() => b.services.habitRepository.initialize())).habits[0].id;
  await p.h.flush(() => p.h.value().habits.completeHabit(id, "2026-11-23")); await p.settle(b);
  const state = await p.read(() => b.services.habitRepository.initialize()); assert.equal(state.completions.length, 1); assert.equal(state.completions[0].habitId, id);
  assert.match(p.h.text(), /Local A habit/); assert.equal(p.inspect().state.habitCompletions.length, 1);
  await p.h.unmount(); b.close(); const reopened = p.make(); assert.deepEqual(await reopened.services.habitRepository.initialize(), state);
  assert.equal(p.h.networkCalls(), 0); assert.deepEqual(p.h.errors, []);
});

test("canonical Capture create/delete preserves the exact other target across reopen", async t => {
  const p = await setup(t); const b = p.make(); await p.render(b);
  await p.h.flush(() => p.h.value().app.addCapture("Local A retained capture")); p.tick();
  await p.h.flush(() => p.h.value().app.addCapture("Local A removable capture"));
  const before = await p.read(() => b.services.captureRepository.initialize()); assert.equal(before.length, 2);
  const removed = before.find(row => row.text === "Local A removable capture")!;
  const retained = before.find(row => row.text === "Local A retained capture")!;
  await p.h.flush(() => p.h.value().app.deleteCapture(removed.id));
  assert.deepEqual(await p.read(() => b.services.captureRepository.initialize()), [retained]);
  await p.h.unmount(); b.close(); assert.deepEqual(await p.make().services.captureRepository.initialize(), [retained]);
  assert.equal(p.h.networkCalls(), 0); assert.deepEqual(p.h.errors, []);
});

test("local A to B to A fences stale actions and subscriptions while IndexedDB data stays separate", async t => {
  const p = await setup(t); const a = p.make(); const b = p.make(localB); await p.render(a); await createPlan(p, a);
  const original = p.h.value(); const aTasks = await p.read(() => a.services.taskRepository.readCurrent());
  await p.render(b, localB); assert.equal(p.h.value().tasks.length, 0); assert.equal(p.inspect().state.tasks.length, 0); assert.equal(p.h.value().xp, 0);
  assert.throws(() => original.planning.completeTask(aTasks[0].id), /Workspace lifetime/);
  await assert.rejects(original.app.addCapture("must not write"), /Workspace lifetime/);
  // Commit an A-only change while B is mounted: B must never consume its notifications.
  await p.h.flush(() => a.services.taskRepository.replace([...aTasks, { id: 55, title: "Local A background", priority: "low", completed: false, createdAt: "2026-11-23T08:00:00.000Z" }], a.services.taskRepository.revision!.authorityOf(aTasks)));
  await until(p.h, () => p.inspect().state.tasks.length === 0); assert.equal((await p.read(() => b.services.taskRepository.readCurrent())).length, 0);
  p.tick(); await p.h.flush(() => { assert.equal(p.h.value().planning.createTask({ title: "Local B only" }).status, "accepted"); }); await p.settle(b);
  await p.render(a); assert.equal(p.h.value().tasks.length, 3); assert.ok(p.h.value().tasks.every(row => row.title.startsWith("Local A")));
  assert.throws(() => original.planning.createTask({ title: "old A" }), /Workspace lifetime/);
  assert.ok(p.h.renders.filter(row => row.key === workspaceKey(localB)).every(row => row.titles.every(title => title.startsWith("Local B")) && row.xp === 0));
  assert.equal((await p.read(() => b.services.taskRepository.readCurrent()))[0].title, "Local B only"); assert.equal(p.h.networkCalls(), 0); assert.deepEqual(p.h.errors, []);
});

test("delayed native repository hydration and late A callbacks cannot expose A under B", async t => {
  const p = await setup(t); const a = p.make(); const b = p.make(localB);
  await a.services.taskRepository.replace([{ id: 71, title: "Local A late", priority: "high", completed: false, createdAt: "2026-11-23T08:00:00.000Z" }]);
  const gate = deferred(); const original = a.services.taskRepository.initialize.bind(a.services.taskRepository);
  a.services.taskRepository.initialize = async phase => { const rows = await original(phase); await gate.promise; return rows; };
  await p.h.render(localA, a.services); await p.render(b, localB); await p.h.flush(() => gate.resolve());
  assert.equal(p.h.value().scope.key, workspaceKey(localB)); assert.deepEqual(p.h.value().tasks, []);
  assert.ok(p.h.renders.filter(row => row.key === workspaceKey(localB)).every(row => row.titles.length === 0));
  assert.equal((await p.read(() => a.services.taskRepository.readCurrent()))[0].title, "Local A late"); assert.deepEqual(p.h.errors, []);
});

test("mounted ATLAS reads the reopened local chain and grounds deterministic priorities and recommendations", async t => {
  const p = await setup(t); const b = p.make(); await p.render(b); await createPlan(p, b);
  const snapshot = p.inspect(); const first = p.h.value().tasks.find(row => row.title === "Local A first task")!;
  assert.equal(snapshot.report.priorities.rankedTasks[0].taskId, first.id);
  assert.ok(snapshot.report.priorities.rankedTasks[0].contributions.some(row => row.ruleId === "goal-alignment"));
  assert.equal(snapshot.brief.primaryFocus.kind, "priority");
  const recommendation = snapshot.recommendations.recommendations.find(row => row.category === "execute-now");
  assert.ok(recommendation?.evidence.some(item => item.value === first.id));
  const beforeTasks = await p.read(() => b.services.taskRepository.readCurrent()); const beforeHistory = await p.read(() => b.services.executionHistoryRepository.readCurrent());
  // Ordinary rerender is a read-only intelligence refresh, not action execution.
  await p.render(b); assert.deepEqual(await p.read(() => b.services.taskRepository.readCurrent()), beforeTasks);
  assert.deepEqual(await p.read(() => b.services.executionHistoryRepository.readCurrent()), beforeHistory); assert.equal(p.h.value().xp, 0);
  assert.equal(p.h.networkCalls(), 0); assert.deepEqual(p.h.errors, []);
  await p.h.close(); b.close(); const reopened = p.make(); const h2 = await mountWorkspace();
  let refreshed: Inspection | undefined;
  const Fixture = h2.load("tests/workspace/localApplicationFixture.tsx").LocalApplicationFixture as ComponentType<Parameters<typeof LocalApplicationFixture>[0]>;
  try {
    await h2.render(localA, reopened.services, createElement(Fixture, { inspect: value => { refreshed = value; } }));
    await until(h2, () => refreshed !== undefined);
    assert.equal(refreshed!.report.priorities.rankedTasks[0].taskId, first.id);
    assert.equal(refreshed!.state.weeklyTargets.length, 1); assert.equal(refreshed!.state.monthlyTargets.length, 1); assert.equal(refreshed!.state.lifeGoals.length, 1);
    assert.ok(refreshed!.recommendations.recommendations.some(row => row.category === "execute-now"));
    assert.equal(h2.networkCalls(), 0); assert.deepEqual(h2.errors, []);
  } finally { await h2.close(); }
});

test("StrictMode canonical remounting against IndexedDB is read-only and unmount retires the lifetime", async t => {
  const p = await setup(t, true); const b = p.make(); await p.render(b); const scope = p.h.value().scope;
  assert.deepEqual(await p.read(() => b.services.taskRepository.readCurrent()), []); assert.deepEqual(await p.read(() => b.services.executionHistoryRepository.readCurrent()), []);
  await p.h.unmount(); assert.equal(scope.isCurrent(), false); assert.throws(() => scope.assertCurrent(), /Workspace lifetime/);
  assert.equal(p.h.networkCalls(), 0); assert.deepEqual(p.h.errors, []);
});
