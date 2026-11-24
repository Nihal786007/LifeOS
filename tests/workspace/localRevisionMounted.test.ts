import test from "node:test";
import assert from "node:assert/strict";
import { executionFixture, command } from "../data/localExecutionFixtures.ts";
import { localA, localB } from "../data/localIndexedDBFixtures.ts";
import { mountWorkspace } from "./workspaceHarness.ts";
import { ExecutionHistoryService } from "../../src/services/ExecutionHistoryService.ts";
import { isRevisionConflict } from "../../src/data/revisionAuthority.ts";
import { workspaceKey } from "../../src/workspace/workspaceIdentity.ts";
async function until(h: Awaited<ReturnType<typeof mountWorkspace>>, predicate: () => boolean) {
  for (let i = 0; i < 100; i++) { try { if (predicate()) return; } catch { /* Native hydration still pending. */ } await h.flush(() => new Promise<void>(resolve => setImmediate(resolve))); }
  assert.ok(predicate(), "Mounted revision proof did not settle");
}

test("a stale mounted Planning callback cannot erase a competing atomic commit; conflict restores saved state", async t => {
  const f = executionFixture(t); const a = f.make(), b = f.make(); await f.seed(a, true); const h = await mountWorkspace();
  try {
    await h.render(localA, a.services); await until(h, () => h.value().tasks.length === 2); const old = h.value().planning;
    await h.flush(() => b.services.taskRepository.execution!.execute(command(), f.authority()));
    await until(h, () => h.value().tasks.find(row => row.id === 4)?.completed === true);
    await h.flush(() => old.createTask({ title: "Synthetic stale callback" }));
    await assert.rejects(h.flush(() => a.services.taskRepository.waitForPersistence()), isRevisionConflict);
    await until(h, () => h.document.querySelector('[role="alert"]') !== null && !h.value().tasks.some(row => row.title === "Synthetic stale callback"));
    assert.match(h.text(), /changed since this snapshot/); assert.equal(h.value().tasks.find(row => row.id === 4)?.completed, true);
    const planning = await h.flush(() => a.services.planningRepository.initialize()); assert.equal(planning.lifeGoals[0].completed, true);
    const history = await h.flush(() => a.services.executionHistoryRepository.readCurrent()); assert.equal(history.length, 4);
    // This is a separate, reviewed user action on newly loaded state, not replay.
    await h.flush(() => { assert.equal(h.value().planning.createTask({ title: "Synthetic reviewed retry" }).status, "accepted"); });
    await h.flush(() => a.settle()); assert.equal((await h.flush(() => a.services.taskRepository.readCurrent())).length, 3);
    assert.deepEqual(await h.flush(() => a.services.executionHistoryRepository.readCurrent()), history); assert.deepEqual(h.errors, []); assert.equal(h.networkCalls(), 0);
  } finally { await h.close(); }
});

test("a stale History service snapshot cannot erase awards and conflict reconciliation derives saved XP", async t => {
  const f = executionFixture(t); const a = f.make(), b = f.make(); await f.seed(a, true); const h = await mountWorkspace(); let hold = false;
  const subscribe = a.services.executionHistoryRepository.subscribe.bind(a.services.executionHistoryRepository);
  a.services.executionHistoryRepository.subscribe = listener => subscribe(event => { if (!hold) listener(event); });
  try {
    await h.render(localA, a.services); await until(h, () => h.value().tasks.length === 2); hold = true;
    await h.flush(() => b.services.taskRepository.execution!.execute(command(), f.authority()));
    const committed = await h.flush(() => b.services.executionHistoryRepository.readCurrent()); assert.equal(committed.length, 4);
    assert.equal(ExecutionHistoryService.getAll().length, 0);
    await h.flush(() => ExecutionHistoryService.save([]));
    await assert.rejects(h.flush(() => a.services.executionHistoryRepository.waitForPersistence()), isRevisionConflict);
    await until(h, () => isRevisionConflict(ExecutionHistoryService.getPersistenceState().error) && h.value().xp > 0);
    assert.match(h.document.querySelector('[role="alert"]')?.textContent ?? "", /changed since this snapshot/);
    assert.deepEqual(ExecutionHistoryService.getAll(), committed); assert.equal(h.value().xp, committed.reduce((sum, row) => sum + row.xpAwarded, 0));
    assert.deepEqual(await h.flush(() => a.services.executionHistoryRepository.readCurrent()), committed); assert.deepEqual(h.errors, []);
    // Even after the service has consumed the latest ledger, an old caller's
    // unversioned full snapshot must not borrow that newer revision.
    hold = false; await h.flush(() => ExecutionHistoryService.save([]));
    await assert.rejects(h.flush(() => a.services.executionHistoryRepository.waitForPersistence()), isRevisionConflict);
    await until(h, () => ExecutionHistoryService.getAll().length === 4);
    assert.deepEqual(await h.flush(() => a.services.executionHistoryRepository.readCurrent()), committed);
  } finally { hold = false; await h.close(); }
});

test("A to B to A retains revision ownership and retired callbacks cannot regain authority", async t => {
  const f = executionFixture(t); const a = f.make(), b = f.make(localB); await f.seed(a); await f.seed(b); const h = await mountWorkspace();
  try {
    await h.render(localA, a.services); await until(h, () => h.value().tasks.length === 2); const old = h.value().planning;
    await h.render(localB, b.services); await until(h, () => h.value().scope.key === workspaceKey(localB));
    assert.throws(() => old.createTask({ title: "Must not cross owner" }), /Workspace lifetime/);
    await h.render(localA, a.services); await until(h, () => h.value().scope.key === workspaceKey(localA));
    assert.throws(() => old.createTask({ title: "Must not regain authority" }), /Workspace lifetime/);
    assert.equal((await h.flush(() => a.services.taskRepository.readCurrent())).length, 2); assert.equal((await h.flush(() => b.services.taskRepository.readCurrent())).length, 2);
    assert.deepEqual(h.errors, []); assert.equal(h.networkCalls(), 0);
  } finally { await h.close(); }
});
