import test from "node:test";
import assert from "node:assert/strict";
import { IDBObjectStore } from "fake-indexeddb";
import { executionFixture, command, stamp } from "./localExecutionFixtures.ts";
import { localB } from "./localIndexedDBFixtures.ts";
import { nativeTransaction } from "./localIndexedDBFixtures.ts";
import { LOCAL_SCHEMA_VERSION } from "../../src/data/local/localWorkspaceDatabase.ts";
import type { LocalTransaction } from "../../src/data/local/localWorkspaceDatabase";
import { ExecutionHistoryService } from "../../src/services/ExecutionHistoryService.ts";
import { createFocusSession } from "../../src/focus/focusSession.ts";
import { recordFocusCompletion } from "../../src/focus/focusAudit.ts";

test("reopen after an interrupted native transaction exposes none of its partial writes", async t => {
  const f = executionFixture(t); const b = f.make(); await f.seed(b, true); const before = await b.services.planningRepository.initialize();
  const original = IDBObjectStore.prototype.add;
  const succeeded = new Set<string>(); let historyWrites = 0;
  t.mock.method(IDBObjectStore.prototype, "add", function(this: IDBObjectStore, ...args: Parameters<typeof original>) {
    const request = original.apply(this, args); const name = (args[0] as { collection?: string }).collection;
    if (name) request.addEventListener("success", () => {
      succeeded.add(name);
      // The fourth History event is the last domain write in this linked slice.
      // All request successes, including the receipt, still precede commit.
      if (name === "execution-history" && ++historyWrites === 4) this.transaction.abort();
    }); return request;
  });
  assert.equal((await b.services.taskRepository.execution!.execute(command(), f.authority())).status, "failed"); t.mock.restoreAll(); b.close();
  assert.equal(historyWrites, 4); assert.deepEqual([...succeeded].sort(), ["execution-history", "life-goals", "monthly-outcomes", "task-execution-receipts", "tasks", "weekly-focuses"]);
  const reopened = f.make(); await reopened.initialize(); assert.equal((await reopened.services.taskRepository.readCurrent())[0].completed, false);
  assert.deepEqual(await reopened.services.planningRepository.initialize(), before); assert.deepEqual(await reopened.services.executionHistoryRepository.readCurrent(), []);
  assert.equal((await reopened.services.taskRepository.execution!.reconcile(command(), f.authority())).status, "not-recorded");
});

test("lost commit confirmation is unknown, blocks replay and reconciles the atomic receipt after reopen", async t => {
  const f = executionFixture(t); const b = f.make(); await f.seed(b, true); const e = b.services.taskRepository.execution!;
  const original = b.database.transaction.bind(b.database); let lose = true;
  t.mock.method(b.database, "transaction", async <T>(mode: "readonly" | "readwrite", work: (tx: LocalTransaction<T>) => void): Promise<T> => {
    const result = await original(mode, work); if (mode === "readwrite" && lose) { lose = false; throw new Error("Synthetic lost acknowledgement"); } return result;
  });
  assert.equal((await e.execute(command(), f.authority())).status, "unknown"); assert.equal(e.getStatus().phase, "unknown");
  const history = await b.services.executionHistoryRepository.readCurrent(); assert.equal(history.length, 4);
  const blocked = await e.execute(command(2), f.authority()); assert.equal(blocked.status, "failed"); if (blocked.status === "failed") assert.equal(blocked.reason, "reconciliation-required");
  assert.deepEqual(await b.services.executionHistoryRepository.readCurrent(), history); t.mock.restoreAll(); b.close();
  const reopened = f.make(); await reopened.initialize(); const r = await reopened.services.taskRepository.execution!.reconcile(command(), f.authority());
  assert.equal(r.status, "recovered"); assert.equal((await reopened.services.taskRepository.readCurrent())[0].completed, true);
  assert.equal((await reopened.services.taskRepository.execution!.execute(command(), f.authority())).status, "recovered");
  assert.deepEqual(await reopened.services.executionHistoryRepository.readCurrent(), history);
});

test("unknown aborted outcome with no receipt never retries automatically and permits explicit retry only after reconciliation", async t => {
  const f = executionFixture(t); const b = f.make(); await f.seed(b); const e = b.services.taskRepository.execution!;
  const original = b.database.transaction.bind(b.database); let lose = true;
  t.mock.method(b.database, "transaction", async <T>(mode: "readonly" | "readwrite", work: (tx: LocalTransaction<T>) => void): Promise<T> => {
    if (mode !== "readwrite" || !lose) return original(mode, work); lose = false;
    try { await original(mode, tx => { work(tx); tx.abort(); }); } catch { /* Lose the authoritative abort acknowledgement in this synthetic transport. */ }
    throw new Error("Synthetic outcome lost");
  });
  assert.equal((await e.execute(command(), f.authority())).status, "unknown"); assert.deepEqual(await b.services.executionHistoryRepository.readCurrent(), []);
  assert.equal((await e.execute(command(), f.authority())).status, "failed"); t.mock.restoreAll();
  assert.equal((await e.reconcile(command(), f.authority())).status, "not-recorded");
  assert.equal((await e.execute(command(), f.authority())).status, "saved"); assert.equal((await b.services.executionHistoryRepository.readCurrent()).length, 1);
});

test("reopen/recomplete preserves canonical parent reversals without farming Task or parent XP", async t => {
  const f = executionFixture(t); const b = f.make(); await f.seed(b, true); const scope = f.authority(), e = b.services.taskRepository.execution!;
  await e.execute(command(), scope); const xp = (await b.services.executionHistoryRepository.readCurrent()).reduce((sum, row) => sum + row.xpAwarded, 0);
  const reversal = await e.execute(command(2, false), scope); assert.equal(reversal.status, "saved");
  const planning = await b.services.planningRepository.initialize(); assert.ok([planning.lifeGoals[0], planning.monthlyOutcomes[0], planning.weeklyFocuses[0]].every(row => !row.completed));
  b.close(); const reopened = f.make(); await reopened.initialize(); const result = await reopened.services.taskRepository.execution!.execute(command(3), f.authority());
  assert.equal(result.status, "saved"); if (result.status === "saved") assert.equal(result.receipt.xpDelta, 0);
  const rows = await reopened.services.executionHistoryRepository.readCurrent(); assert.equal(rows.length, 12); assert.equal(rows.reduce((sum, row) => sum + row.xpAwarded, 0), xp);
  assert.equal(rows.filter(row => row.type === "task_completed" && row.xpAwarded > 0).length, 1);
});

test("competing covered clients completing the same Task award exactly one canonical batch", async t => {
  const f = executionFixture(t); const a = f.make(), b = f.make(); await f.seed(a, true); await b.initialize();
  const results = await Promise.all([a.services.taskRepository.execution!.execute(command(), f.authority()), b.services.taskRepository.execution!.execute(command(2), f.authority())]);
  assert.ok(results.every(r => r.status === "saved")); assert.equal(results.filter(r => r.status === "saved" && r.receipt.changed).length, 1);
  assert.equal((await a.services.executionHistoryRepository.readCurrent()).length, 4);
});

test("retirement after final native write dispatch can finish only in A and never grants later A authority", async t => {
  const f = executionFixture(t); const a = f.make(), b = f.make(localB); await f.seed(a); await f.seed(b); const scope = f.authority(); const original = IDBObjectStore.prototype.add;
  t.mock.method(IDBObjectStore.prototype, "add", function(this: IDBObjectStore, ...args: Parameters<typeof original>) {
    const req = original.apply(this, args); if ((args[0] as { collection?: string }).collection === "tasks") req.addEventListener("success", () => scope.retire()); return req;
  });
  assert.equal((await a.services.taskRepository.execution!.execute(command(), scope)).status, "saved"); t.mock.restoreAll();
  assert.equal((await b.services.taskRepository.readCurrent())[0].completed, false); assert.deepEqual(await b.services.executionHistoryRepository.readCurrent(), []);
  assert.equal((await a.services.taskRepository.execution!.execute(command(2), scope)).status, "failed");
  assert.equal((await a.services.taskRepository.execution!.reconcile(command(), f.authority())).status, "recovered");
});

test("authorized History deletion keeps exact-ID semantics; receipt recovery does not resurrect events or XP", async t => {
  const f = executionFixture(t); const b = f.make(); await f.seed(b); const e = b.services.taskRepository.execution!; await e.execute(command(), f.authority());
  const h = b.services.executionHistoryRepository; const event = (await h.readCurrent())[0];
  await h.append([{ id: event.id, type: "system", entityId: 5, title: "Synthetic same numeric ID", createdAt: stamp, xpAwarded: 0 }, { id: 99, type: "system", entityId: 5, title: "Synthetic retained", createdAt: stamp, xpAwarded: 0 }]);
  await h.remove(event.id, h.revision!.authorityOf(await h.readCurrent())); const retained = await h.readCurrent(); assert.equal(retained.length, 1); assert.equal(retained[0].id, 99);
  assert.equal((await e.reconcile(command(), f.authority())).status, "recovered"); assert.deepEqual(await h.readCurrent(), retained);
  // No new award is fabricated to "repair" a deliberately deleted completion event.
  assert.equal((await e.execute(command(2), f.authority())).status, "failed"); assert.deepEqual(await h.readCurrent(), retained);
});

test("pre-existing completed Task without History is rejected rather than fabricating a recovery award", async t => {
  const f = executionFixture(t); const b = f.make(); await f.seed(b); const tasks = await b.services.taskRepository.readCurrent();
  await b.services.taskRepository.replace(tasks.map(row => row.id === 4 ? { ...row, completed: true, completedAt: stamp } : row), b.services.taskRepository.revision!.authorityOf(tasks));
  assert.equal((await b.services.taskRepository.execution!.execute(command(), f.authority())).status, "failed");
  assert.deepEqual(await b.services.executionHistoryRepository.readCurrent(), []); assert.equal((await b.services.taskRepository.readCurrent())[0].completedAt, stamp);
});

test("corrupt or payload-bearing receipt is not trusted, returned or overwritten during recovery", async t => {
  const f = executionFixture(t); const b = f.make(); await f.seed(b); const payload = { ...command(), version: 1, owner: "local:foreign", changed: true, eventCount: 1, xpDelta: 25, committedAt: stamp, approvalFingerprint: "synthetic-private" };
  await b.database.transaction("readwrite", tx => tx.add("task-execution-receipts", command().operationId, payload));
  await assert.rejects(b.services.taskRepository.execution!.reconcile(command(), f.authority()));
  assert.equal((await b.services.taskRepository.execution!.execute(command(), f.authority())).status, "failed");
  assert.deepEqual(await b.services.executionHistoryRepository.readCurrent(), []);
  const retained = await b.database.transaction("readonly", tx => tx.get("task-execution-receipts", command().operationId, value => tx.result(value))); assert.deepEqual(retained, payload);
});

test("existing confirmed zero-XP Focus append reopens and same-session lookup does not replay", async t => {
  const f = executionFixture(t); const b = f.make(); await f.seed(b); const repo = b.services.executionHistoryRepository;
  ExecutionHistoryService.configureRepository(repo); await ExecutionHistoryService.initialize();
  const session = createFocusSession(4, "synthetic_local_a", stamp, "synthetic-focus-recovery-session");
  try {
    const dependencies = { getAll: () => ExecutionHistoryService.getAll(), appendConfirmed: (rows: Parameters<typeof ExecutionHistoryService.appendConfirmed>[0]) => ExecutionHistoryService.appendConfirmedForRepository(repo, rows), createExecutionId: () => 50 };
    const first = await recordFocusCompletion(session, "2026-11-23T08:01:00.000Z", dependencies); assert.equal(first.alreadyRecorded, false); assert.equal(first.executionRecord.xpAwarded, 0);
    ExecutionHistoryService.releaseRepository(repo); b.close(); const reopened = f.make(); const reopenedRepo = reopened.services.executionHistoryRepository;
    ExecutionHistoryService.configureRepository(reopenedRepo); await ExecutionHistoryService.initialize();
    const again = await recordFocusCompletion(session, "2026-11-23T08:01:00.000Z", { ...dependencies, appendConfirmed: rows => ExecutionHistoryService.appendConfirmedForRepository(reopenedRepo, rows) });
    assert.equal(again.alreadyRecorded, true); assert.equal((await reopenedRepo.readCurrent()).length, 1); assert.equal(ExecutionHistoryService.getTotalXP(), 0);
    ExecutionHistoryService.releaseRepository(reopenedRepo);
  } finally { ExecutionHistoryService.releaseRepository(repo); }
});
test("independent clients racing the exact same operation commit one receipt and one History batch", async t => {
  const f = executionFixture(t); const a = f.make(), b = f.make(); await f.seed(a, true); await b.initialize();
  const outcomes = await Promise.all([a.services.taskRepository.execution!.execute(command(), f.authority()), b.services.taskRepository.execution!.execute(command(), f.authority())]);
  assert.deepEqual(outcomes.map(row => row.status).sort(), ["recovered", "saved"]);
  assert.equal((await b.services.executionHistoryRepository.readCurrent()).length, 4);
});
test("versionchange retires execution and incompatible reopening preserves committed receipts and data", async t => {
  const f = executionFixture(t); const b = f.make(); await f.seed(b); await b.services.taskRepository.execution!.execute(command(), f.authority());
  const future = await f.f.native(undefined, LOCAL_SCHEMA_VERSION + 1); assert.equal(future.version, LOCAL_SCHEMA_VERSION + 1);
  assert.equal((await b.services.taskRepository.execution!.execute(command(2), f.authority())).status, "failed");
  const fresh = f.make(); assert.equal((await fresh.services.taskRepository.execution!.execute(command(2), f.authority())).status, "failed");
  const rows = await nativeTransaction<{ collection: string }[]>(future, "records", "readonly", (tx, result) => { const request = tx.objectStore("records").getAll(); request.onsuccess = () => result(request.result); });
  assert.equal(rows.filter(row => row.collection === "tasks").length, 2); assert.equal(rows.filter(row => row.collection === "execution-history").length, 1);
  assert.equal(rows.filter(row => row.collection === "task-execution-receipts").length, 1);
});
test("the existing Task persistence barrier waits for a pending atomic execution and rejects an unconfirmed outcome", async t => {
  const f = executionFixture(t); const b = f.make(); await f.seed(b); const original = b.database.transaction.bind(b.database);
  let enter!: () => void, release!: () => void;
  const entered = new Promise<void>(resolve => { enter = resolve; }), gate = new Promise<void>(resolve => { release = resolve; });
  let hold = true;
  t.mock.method(b.database, "transaction", async <T>(mode: "readonly" | "readwrite", work: (tx: LocalTransaction<T>) => void): Promise<T> => {
    if (mode === "readwrite" && hold) { hold = false; enter(); await gate; } return original(mode, work);
  });
  const execution = b.services.taskRepository.execution!.execute(command(), f.authority()); await entered;
  let settled = false; const barrier = b.services.taskRepository.waitForPersistence().then(() => { settled = true; });
  await new Promise<void>(resolve => setImmediate(resolve));
  const premature = settled; release(); await execution; await barrier; assert.equal(premature, false);
  t.mock.restoreAll();
  // A known failed new command cannot be certified by the generic Task barrier.
  assert.equal((await b.services.taskRepository.execution!.execute(command(2, true, 999), f.authority())).status, "failed");
  await assert.rejects(b.services.taskRepository.waitForPersistence());
  assert.equal((await b.services.taskRepository.readCurrent())[0].completed, true);
});
