import test from "node:test";
import assert from "node:assert/strict";
import { IDBObjectStore } from "fake-indexeddb";
import { executionFixture, command, task } from "./localExecutionFixtures.ts";
import { localB } from "./localIndexedDBFixtures.ts";
import { ExecutionKernel } from "../../src/engines/ExecutionKernel.ts";
import { ExecutionService } from "../../src/services/ExecutionService.ts";

test("atomic local completion commits Task, History, receipt and derived XP", async t => {
  const f = executionFixture(t); const b = f.make(); await f.seed(b); const e = b.services.taskRepository.execution!;
  const result = await e.execute(command(), f.authority()); assert.equal(result.status, "saved");
  const tasks = await b.services.taskRepository.readCurrent(), history = await b.services.executionHistoryRepository.readCurrent();
  assert.equal(tasks[0].completed, true); assert.deepEqual(tasks[1], task(5)); assert.equal(history.length, 1); assert.ok(history[0].xpAwarded > 0);
  if (result.status === "saved") { assert.equal(result.receipt.xpDelta, history[0].xpAwarded); assert.equal(result.receipt.eventCount, 1); }
  assert.equal(e.getStatus().phase, "saved"); assert.equal((await e.reconcile(command(), f.authority())).status, "recovered");
});
test("linked final-child completion atomically includes Weekly, Monthly and Goal transitions", async t => {
  const f = executionFixture(t); const b = f.make(); await f.seed(b, true); const result = await b.services.taskRepository.execution!.execute(command(), f.authority());
  assert.equal(result.status, "saved"); const planning = await b.services.planningRepository.initialize();
  for (const row of [planning.lifeGoals[0], planning.monthlyOutcomes[0], planning.weeklyFocuses[0]]) { assert.equal(row.completed, true); assert.equal(row.progress, 100); }
  const h = await b.services.executionHistoryRepository.readCurrent(); assert.deepEqual(h.map(r => r.type).sort(), ["life_goal_completed", "monthly_completed", "task_completed", "weekly_completed"]);
  assert.equal(result.status === "saved" && result.receipt.xpDelta, h.reduce((sum, r) => sum + r.xpAwarded, 0));
});
test("same durable operation ID replays its receipt without new History or XP", async t => {
  const f = executionFixture(t); const b = f.make(); await f.seed(b); const e = b.services.taskRepository.execution!, scope = f.authority();
  const first = await e.execute(command(), scope); const rows = await b.services.executionHistoryRepository.readCurrent();
  const again = await e.execute(command(), scope); assert.equal(first.status, "saved"); assert.equal(again.status, "recovered");
  assert.deepEqual(await b.services.executionHistoryRepository.readCurrent(), rows);
});
test("rapid fresh completion commands do not duplicate the desired-state event", async t => {
  const f = executionFixture(t); const b = f.make(); await f.seed(b); const e = b.services.taskRepository.execution!, scope = f.authority();
  const outcomes = await Promise.all([e.execute(command(1), scope), e.execute(command(2), scope), e.execute(command(3), scope)]);
  assert.ok(outcomes.every(row => row.status === "saved")); assert.equal((await b.services.executionHistoryRepository.readCurrent()).length, 1);
});
test("same operation ID cannot be retargeted to another Task or desired state", async t => {
  const f = executionFixture(t); const b = f.make(); await f.seed(b); const e = b.services.taskRepository.execution!, scope = f.authority();
  await e.execute(command(), scope);
  assert.equal((await e.execute(command(1, true, 5), scope)).status, "failed"); assert.equal((await e.execute(command(1, false), scope)).status, "failed");
  assert.equal((await b.services.taskRepository.readCurrent())[1].completed, false); assert.equal((await b.services.executionHistoryRepository.readCurrent()).length, 1);
});
test("native request success followed by abort rolls back every domain and command receipt", async t => {
  const f = executionFixture(t); const b = f.make(); await f.seed(b, true); const before = await b.services.planningRepository.initialize(); const original = IDBObjectStore.prototype.add;
  t.mock.method(IDBObjectStore.prototype, "add", function(this: IDBObjectStore, ...args: Parameters<typeof original>) {
    const req = original.apply(this, args); if (this.name === "records") req.addEventListener("success", () => this.transaction.abort()); return req;
  });
  assert.equal((await b.services.taskRepository.execution!.execute(command(), f.authority())).status, "failed"); t.mock.restoreAll();
  assert.equal((await b.services.taskRepository.readCurrent())[0].completed, false); assert.deepEqual(await b.services.planningRepository.initialize(), before);
  assert.deepEqual(await b.services.executionHistoryRepository.readCurrent(), []); assert.equal((await b.services.taskRepository.execution!.reconcile(command(), f.authority())).status, "not-recorded");
});
test("quota failure on the last receipt write cannot leave earlier domain writes committed", async t => {
  const f = executionFixture(t); const b = f.make(); await f.seed(b, true); const original = IDBObjectStore.prototype.add;
  t.mock.method(IDBObjectStore.prototype, "add", function(this: IDBObjectStore, ...args: Parameters<typeof original>) {
    if ((args[0] as { collection?: string }).collection === "task-execution-receipts") throw new DOMException("Synthetic private detail", "QuotaExceededError"); return original.apply(this, args);
  });
  const result = await b.services.taskRepository.execution!.execute(command(), f.authority()); assert.equal(result.status, "failed"); if (result.status === "failed") assert.equal(result.reason, "quota-exceeded");
  t.mock.restoreAll(); assert.equal((await b.services.taskRepository.readCurrent())[0].completed, false); assert.deepEqual(await b.services.executionHistoryRepository.readCurrent(), []);
  assert.equal((await b.services.planningRepository.initialize()).lifeGoals[0].completed, false);
});
test("success is not published at request success before the final transaction completes", async t => {
  const f = executionFixture(t); const b = f.make(); await f.seed(b); const e = b.services.taskRepository.execution!; const original = IDBObjectStore.prototype.add; let checked = false;
  t.mock.method(IDBObjectStore.prototype, "add", function(this: IDBObjectStore, ...args: Parameters<typeof original>) {
    const req = original.apply(this, args); if ((args[0] as { collection?: string }).collection === "task-execution-receipts") req.addEventListener("success", () => { checked = true; assert.equal(e.getStatus().phase, "saving"); }); return req;
  }); assert.equal((await e.execute(command(), f.authority())).status, "saved"); assert.equal(checked, true);
});
test("reopened services read a committed receipt without replay or mutable receipt aliasing", async t => {
  const f = executionFixture(t); const b = f.make(); await f.seed(b); const result = await b.services.taskRepository.execution!.execute(command(), f.authority());
  if (result.status === "saved") result.receipt.taskId = 5; b.close(); const reopened = f.make(); await reopened.initialize();
  const r = await reopened.services.taskRepository.execution!.execute(command(), f.authority()); assert.equal(r.status, "recovered");
  if (r.status === "recovered") assert.equal(r.receipt.taskId, 4); assert.equal((await reopened.services.executionHistoryRepository.readCurrent()).length, 1);
});
test("A execution rejects B authority and an old A lifetime even after a later A begins", async t => {
  const f = executionFixture(t); const a = f.make(), b = f.make(localB); await f.seed(a); await f.seed(b);
  const old = f.authority(); old.retire(); const e = a.services.taskRepository.execution!;
  assert.equal((await e.execute(command(), f.authority(localB))).status, "failed"); assert.equal((await e.execute(command(), old)).status, "failed");
  assert.equal((await e.execute(command(), f.authority())).status, "saved"); assert.deepEqual(await b.services.executionHistoryRepository.readCurrent(), []);
  assert.equal((await b.services.taskRepository.readCurrent())[0].completed, false);
});
test("retirement during native reads aborts before any writes and cannot redirect to B", async t => {
  const f = executionFixture(t); const b = f.make(); await f.seed(b); const scope = f.authority(); const original = IDBObjectStore.prototype.get;
  t.mock.method(IDBObjectStore.prototype, "get", function(this: IDBObjectStore, ...args: Parameters<typeof original>) {
    const req = original.apply(this, args); req.addEventListener("success", () => scope.retire()); return req;
  }); assert.equal((await b.services.taskRepository.execution!.execute(command(), scope)).status, "failed"); t.mock.restoreAll();
  assert.equal((await b.services.taskRepository.readCurrent())[0].completed, false); assert.deepEqual(await b.services.executionHistoryRepository.readCurrent(), []);
});
test("missing Tasks, malformed commands and private extra payloads are rejected", async t => {
  const f = executionFixture(t); const b = f.make(); await f.seed(b); const e = b.services.taskRepository.execution!;
  for (const cmd of [command(1, true, 99), { ...command(), operationId: "not-uuid" }, { ...command(), approvalFingerprint: "synthetic-private-payload" }]) {
    assert.equal((await e.execute(cmd, f.authority())).status, "failed");
  }
  assert.deepEqual(await b.services.executionHistoryRepository.readCurrent(), []);
});
test("Kernel preparation retains existing domain rules with no singleton History writer", () => {
  const previous = { tasks: [task()], lifeGoals: [], monthlyTargets: [], weeklyTargets: [] };
  const result = ExecutionKernel.prepare(ExecutionService.completeTask(previous, 4), previous, []);
  assert.equal(result.tasks[0].completed, true); assert.ok(result.executionRecords[0].xpAwarded > 0); assert.equal(previous.tasks[0].completed, false);
});
test("independent covered clients serialize fresh reads without lost Tasks or duplicate XP", async t => {
  const f = executionFixture(t); const a = f.make(), b = f.make(); await f.seed(a); await b.initialize();
  await Promise.all([a.services.taskRepository.execution!.execute(command(1), f.authority()), b.services.taskRepository.execution!.execute(command(2, true, 5), f.authority())]);
  assert.ok((await a.services.taskRepository.readCurrent()).every(row => row.completed)); assert.equal((await a.services.executionHistoryRepository.readCurrent()).length, 2);
});
test("local execution requires no network, authentication or hosted intelligence", async t => {
  let calls = 0; t.mock.method(globalThis, "fetch", async () => { calls++; throw new Error("Network forbidden"); });
  const f = executionFixture(t); const b = f.make(); await f.seed(b); await b.services.taskRepository.execution!.execute(command(), f.authority()); assert.equal(calls, 0);
});
