import test from "node:test";
import assert from "node:assert/strict";
import { executionFixture, command } from "../data/localExecutionFixtures.ts";
import { localA, localB } from "../data/localIndexedDBFixtures.ts";
import { deferred, mountWorkspace } from "./workspaceHarness.ts";
import type { TaskExecutionOutcome } from "../../src/data/tasks/taskExecutionBoundary";
import type { LocalTransaction } from "../../src/data/local/localWorkspaceDatabase";
import { workspaceKey } from "../../src/workspace/workspaceIdentity.ts";

async function ready(h: Awaited<ReturnType<typeof mountWorkspace>>, key = workspaceKey(localA)) {
  for (let i = 0; i < 100; i++) {
    try { if (h.value().scope.key === key && h.value().tasks.length === 2) return; } catch { /* Native hydration still pending. */ }
    await h.flush(() => new Promise<void>(resolve => setImmediate(resolve)));
  }
  assert.fail("Canonical native hydration did not settle");
}
test("mounted unknown outcome never becomes false failure or automatic replay and read-only reconciliation restores status", async t => {
  const f = executionFixture(t); const b = f.make(); await f.seed(b); const h = await mountWorkspace();
  try {
    await h.render(localA, b.services); await ready(h); const original = b.database.transaction.bind(b.database); let lose = true;
    t.mock.method(b.database, "transaction", async <T>(mode: "readonly" | "readwrite", work: (tx: LocalTransaction<T>) => void): Promise<T> => {
      const result = await original(mode, work); if (mode === "readwrite" && lose) { lose = false; throw new Error("Synthetic acknowledgement lost"); } return result;
    });
    const outcome = await h.flush(() => h.value().planning.completeTask(4)); assert.equal(outcome?.status, "unknown");
    assert.match(h.document.querySelector('[role="alert"]')?.textContent ?? "", /may have completed/); assert.equal(h.value().planning.taskExecutionStatus?.phase, "unknown");
    const history = await h.flush(() => b.services.executionHistoryRepository.readCurrent()); assert.equal(history.length, 1);
    const again = await h.flush(() => h.value().planning.completeTask(4)); assert.equal(again?.status, "failed");
    assert.equal(h.value().planning.taskExecutionStatus?.phase, "unknown"); t.mock.restoreAll();
    assert.ok(outcome && outcome.status === "unknown");
    const result = await h.flush(() => b.services.taskRepository.execution!.reconcile({ operationId: outcome.operationId, taskId: 4, completed: true }, h.value().scope));
    assert.equal(result.status, "recovered"); assert.equal(h.value().planning.taskExecutionStatus?.phase, "recovered");
    assert.match(h.text(), /Previously committed/); assert.deepEqual(await h.flush(() => b.services.executionHistoryRepository.readCurrent()), history);
    assert.equal(h.networkCalls(), 0); assert.deepEqual(h.errors, []);
  } finally { await h.close(); }
});

test("pending local execution cannot cross an actual mounted A to B to A transition", async t => {
  const f = executionFixture(t); const a = f.make(), b = f.make(localB); await f.seed(a); await f.seed(b);
  const priorB = await b.services.taskRepository.readCurrent();
  await b.services.taskRepository.replace(priorB.map(row => ({ ...row, title: `B only ${row.id}` })), b.services.taskRepository.revision!.authorityOf(priorB));
  const h = await mountWorkspace(); const entered = deferred(), release = deferred(); let pending: Promise<TaskExecutionOutcome> | undefined;
  try {
    await h.render(localA, a.services); await ready(h); const old = h.value(); const original = a.database.transaction.bind(a.database); let hold = true;
    t.mock.method(a.database, "transaction", async <T>(mode: "readonly" | "readwrite", work: (tx: LocalTransaction<T>) => void): Promise<T> => {
      if (mode === "readwrite" && hold) { hold = false; entered.resolve(); await release.promise; } return original(mode, work);
    });
    await h.flush(() => { pending = old.planning.completeTask(4) as Promise<TaskExecutionOutcome>; }); await h.flush(() => entered.promise);
    await h.render(localB, b.services); await ready(h, workspaceKey(localB)); await h.flush(() => release.resolve());
    assert.equal((await h.flush(() => pending!)).status, "failed");
    assert.ok(h.value().tasks.every(row => row.title.startsWith("B only"))); assert.equal(h.value().xp, 0);
    assert.deepEqual(await h.flush(() => b.services.executionHistoryRepository.readCurrent()), []); t.mock.restoreAll();
    await h.render(localA, a.services); await ready(h); assert.equal(h.value().tasks[0].completed, false);
    assert.throws(() => old.planning.completeTask(4), /Workspace lifetime/);
    assert.equal((await h.flush(() => a.services.taskRepository.execution!.execute(command(), h.value().scope))).status, "saved");
    assert.equal(h.networkCalls(), 0); assert.deepEqual(h.errors, []);
  } finally { release.resolve(); await h.close(); }
});

test("existing Habit completion/reversal reopens its exact records without claiming cross-domain atomicity or XP", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 10, 23, 8) });
  const f = executionFixture(t); const b = f.make(); await f.seed(b); const h = await mountWorkspace();
  try {
    await h.render(localA, b.services); await ready(h);
    await h.flush(() => h.value().habits.createHabit({ name: "Synthetic recovery habit", startDate: "2026-11-23", activeDays: ["monday"] })); await h.flush(() => b.settle());
    const id = (await h.flush(() => b.services.habitRepository.initialize())).habits[0].id; t.mock.timers.tick(10);
    await h.flush(() => h.value().habits.completeHabit(id, "2026-11-23")); await h.flush(() => b.settle());
    assert.equal((await h.flush(() => b.services.habitRepository.initialize())).completions.length, 1); t.mock.timers.tick(10);
    await h.flush(() => h.value().habits.uncompleteHabit(id, "2026-11-23")); await h.flush(() => b.settle());
    const history = await h.flush(() => b.services.executionHistoryRepository.readCurrent()); assert.deepEqual(history.map(row => row.type), ["habit_uncompleted", "habit_completed"]);
    assert.ok(history.every(row => row.xpAwarded === 0)); assert.equal(h.value().xp, 0); assert.deepEqual(h.errors, []);
    await h.unmount(); b.close(); const reopened = f.make(); assert.equal((await reopened.services.habitRepository.initialize()).completions.length, 0);
    assert.deepEqual(await reopened.services.executionHistoryRepository.initialize(), history);
  } finally { await h.close(); }
});
