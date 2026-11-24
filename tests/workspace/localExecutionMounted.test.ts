import test from "node:test";
import assert from "node:assert/strict";
import { IDBObjectStore } from "fake-indexeddb";
import { executionFixture } from "../data/localExecutionFixtures.ts";
import { localA } from "../data/localIndexedDBFixtures.ts";
import { mountWorkspace } from "./workspaceHarness.ts";
import type { TaskRepositoryEvent } from "../../src/data/tasks/asyncTaskRepository";
import type { PlanningRepositoryEvent } from "../../src/data/planning/asyncPlanningRepository";

async function ready(h: Awaited<ReturnType<typeof mountWorkspace>>) {
  for (let i = 0; i < 100; i++) {
    try { if (h.value().tasks.length === 2) return; } catch { /* Providers still hydrating native requests. */ }
    await h.flush(() => new Promise<void>(resolve => setImmediate(resolve)));
  }
  assert.fail("Canonical provider hydration did not settle");
}
test("mounted explicit Goal completion uses the local transaction and refreshes committed children", async t => {
  const f = executionFixture(t), bundle = f.make(), h = await mountWorkspace();
  await f.seed(bundle, true);
  try {
    await h.render(localA, bundle.services);
    await ready(h);
    await h.flush(() => h.value().planning.completeLifeGoal(1));
    await h.flush(() => bundle.settle());
    for (let i = 0; i < 100 && !h.value().tasks[0].completed; i++) {
      await h.flush(() => new Promise<void>(resolve => setImmediate(resolve)));
    }
    assert.equal(h.value().tasks[0].completed, true);
    assert.equal(h.value().tasks[1].completed, false);
    assert.match(h.text(), /Planning execution saved on this device/);
    const history = await h.flush(() => bundle.services.executionHistoryRepository.readCurrent());
    assert.equal(history.filter(row => row.type === "life_goal_completed").length, 1);
    assert.equal(h.value().xp, history.reduce((total, row) => total + row.xpAwarded, 0));
    assert.equal(h.networkCalls(), 0);
    assert.deepEqual(h.errors, []);
  } finally { await h.close(); }
});
test("mounted local completion reports saved only after atomic commit and hydrates canonical History/XP", async t => {
  const f = executionFixture(t); const b = f.make(); await f.seed(b); const h = await mountWorkspace();
  try {
    await h.render(localA, b.services); await ready(h);
    const result = await h.flush(() => h.value().planning.completeTask(4)); assert.equal(result?.status, "saved");
    await h.flush(() => b.settle());
    // Repository notifications hydrate actual canonical providers rather than a second optimistic applyState write.
    for (let i = 0; i < 100 && !h.value().tasks[0].completed; i++) await h.flush(() => new Promise<void>(resolve => setImmediate(resolve)));
    assert.equal(h.value().tasks[0].completed, true); assert.equal(h.value().planning.taskExecutionStatus?.phase, "saved");
    assert.match(h.text(), /Task execution saved on this device/); assert.ok(h.value().xp > 0);
    const history = await h.flush(() => b.services.executionHistoryRepository.readCurrent()); assert.equal(history.length, 1);
    assert.equal(h.value().xp, history.reduce((sum, row) => sum + row.xpAwarded, 0)); assert.equal(h.networkCalls(), 0); assert.deepEqual(h.errors, []);
  } finally { await h.close(); }
});
test("mounted quota failure keeps Task and XP unchanged and exposes a truthful failure alert", async t => {
  const f = executionFixture(t); const b = f.make(); await f.seed(b); const h = await mountWorkspace();
  try {
    await h.render(localA, b.services); await ready(h); const original = IDBObjectStore.prototype.add;
    t.mock.method(IDBObjectStore.prototype, "add", function(this: IDBObjectStore, ...args: Parameters<typeof original>) {
      if ((args[0] as { collection?: string }).collection === "task-execution-receipts") throw new DOMException("Synthetic", "QuotaExceededError"); return original.apply(this, args);
    });
    const result = await h.flush(() => h.value().planning.completeTask(4)); assert.equal(result?.status, "failed");
    assert.equal(h.value().tasks[0].completed, false); assert.equal(h.value().xp, 0); assert.equal(h.value().planning.taskExecutionStatus?.phase, "failed");
    assert.match(h.document.querySelector('[role="alert"]')?.textContent ?? "", /not saved/);
    t.mock.restoreAll(); assert.deepEqual(await h.flush(() => b.services.executionHistoryRepository.readCurrent()), []); assert.deepEqual(h.errors, []);
  } finally { await h.close(); }
});
test("coalesced subscription delivery after optimistic creation cannot hide the committed local execution", async t => {
  const f = executionFixture(t); const b = f.make(); await f.seed(b, true); const h = await mountWorkspace();
  let hold = false; let latestTask: TaskRepositoryEvent | undefined, latestPlan: PlanningRepositoryEvent | undefined;
  let taskListener: ((event: TaskRepositoryEvent) => void) | undefined, planListener: ((event: PlanningRepositoryEvent) => void) | undefined;
  const taskSubscribe = b.services.taskRepository.subscribe.bind(b.services.taskRepository), planSubscribe = b.services.planningRepository.subscribe.bind(b.services.planningRepository);
  b.services.taskRepository.subscribe = listener => { taskListener = listener; return taskSubscribe(event => { if (hold) latestTask = event; else listener(event); }); };
  b.services.planningRepository.subscribe = listener => { planListener = listener; return planSubscribe(event => { if (hold) latestPlan = event; else listener(event); }); };
  try {
    await h.render(localA, b.services); await ready(h); hold = true;
    await h.flush(() => { assert.equal(h.value().planning.createTask({ title: "Synthetic additional Task" }).status, "accepted"); return h.value().planning.completeTask(4); });
    await h.flush(() => b.settle()); await h.flush(() => b.services.taskRepository.readCurrent()); await h.flush(() => b.services.planningRepository.initialize());
    hold = false; await h.flush(() => { if (latestTask) taskListener?.(latestTask); if (latestPlan) planListener?.(latestPlan); });
    for (let i = 0; i < 100 && !h.value().tasks.find(row => row.id === 4)?.completed; i++) await h.flush(() => new Promise<void>(resolve => setImmediate(resolve)));
    assert.equal(h.value().tasks.find(row => row.id === 4)?.completed, true); assert.equal(h.value().tasks.length, 3);
    assert.equal((await h.flush(() => b.services.planningRepository.initialize())).lifeGoals[0].completed, true);
    assert.equal(h.value().planning.taskExecutionStatus?.phase, "saved"); assert.deepEqual(h.errors, []);
  } finally { await h.close(); }
});
