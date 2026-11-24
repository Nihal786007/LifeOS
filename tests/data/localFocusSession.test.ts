import test from "node:test";
import assert from "node:assert/strict";
import { IDBObjectStore } from "fake-indexeddb";
import { executionFixture, stamp } from "./localExecutionFixtures.ts";
import { localB } from "./localIndexedDBFixtures.ts";
import type { LocalTransaction } from "../../src/data/local/localWorkspaceDatabase";
import { createFocusSession, focusSessionStorageKey } from "../../src/focus/focusSession.ts";

const sessionId = "46400000-0000-4000-8000-000000000001";
const later = "2026-11-23T08:30:00.000Z";
const complete = { kind: "complete", confirmedMs: 60_000 } as const;
const hasCode = (code: string) => (error: unknown) =>
  typeof error === "object" && error !== null && "code" in error && error.code === code;

test("local Focus lifecycle reopens running and paused without awarding wall time", async t => {
  const f = executionFixture(t);
  const a = f.make(), scope = f.authority();
  await f.seed(a);
  const started = await a.focus.start(4, sessionId, stamp, scope);
  assert.equal(started.session.status, "running");
  a.close();
  const b = f.make();
  assert.deepEqual(await b.focus.read(scope), started);
  const paused = await b.focus.transition(started, { kind: "pause" }, later, scope);
  assert.ok("session" in paused && paused.session.status === "paused");
  b.close();
  const c = f.make();
  assert.deepEqual(await c.focus.read(scope), paused);
  const resumed = await c.focus.transition(paused, { kind: "resume" }, later, scope);
  assert.ok("session" in resumed && resumed.session.status === "running");
  const final = await c.focus.transition(resumed, complete, "2026-11-24T10:00:00.000+01:00", scope);
  assert.ok("receipt" in final);
  const records = await c.services.executionHistoryRepository.readCurrent();
  assert.deepEqual(records, [final.receipt.event]);
  assert.equal(records[0].metadata?.durationMs, 60_000);
  assert.equal(records[0].metadata?.durationEvidence, "user_confirmed");
  assert.equal(records.reduce((sum, row) => sum + row.xpAwarded, 0), 0);
  assert.equal((await c.services.taskRepository.readCurrent())[0].completed, false);
});

test("local Focus cancel leaves a tombstone and emits no History", async t => {
  const f = executionFixture(t), a = f.make(), scope = f.authority();
  await f.seed(a);
  const active = await a.focus.start(4, sessionId, stamp, scope);
  const saved = await a.focus.transition(active, { kind: "cancel" }, later, scope);
  assert.ok("receipt" in saved && saved.receipt.event === null);
  const b = f.make();
  assert.equal(await b.focus.read(scope), null);
  assert.deepEqual(await b.focus.reconcile(sessionId, scope), saved.receipt);
  await assert.rejects(b.focus.start(4, sessionId, later, scope));
  await assert.rejects(b.focus.transition(active, complete, later, scope), hasCode("revision-conflict"));
  assert.deepEqual(await b.services.executionHistoryRepository.readCurrent(), []);
});

test("a backwards clock or unconfirmed duration cannot finalize local Focus", async t => {
  const f = executionFixture(t), a = f.make(), scope = f.authority();
  await f.seed(a);
  const active = await a.focus.start(4, sessionId, stamp, scope);
  await assert.rejects(a.focus.transition(active, complete, "2026-11-23T07:59:00Z", scope), hasCode("invalid-record"));
  await assert.rejects(a.focus.transition(active, { ...complete, confirmedMs: 0 }, later, scope), hasCode("invalid-record"));
  assert.deepEqual(await a.focus.read(scope), active);
  assert.equal(await a.focus.reconcile(sessionId, scope), null);
  assert.deepEqual(await a.services.executionHistoryRepository.readCurrent(), []);
});

test("competing Focus clients reject old revisions and record the winning request once", async t => {
  const f = executionFixture(t), a = f.make(), b = f.make(), scope = f.authority();
  await f.seed(a);
  const active = await a.focus.start(4, sessionId, stamp, scope);
  const paused = await b.focus.transition(active, { kind: "pause" }, later, scope);
  await assert.rejects(a.focus.transition(active, complete, later, scope), hasCode("revision-conflict"));
  assert.ok("session" in paused);
  const results = await Promise.all([a.focus.transition(paused, complete, later, scope), b.focus.transition(paused, complete, later, scope)]);
  assert.deepEqual(results.map(result => "status" in result && result.status).sort(), ["recovered", "saved"]);
  await assert.rejects(b.focus.transition(paused, { ...complete, confirmedMs: 90_000 }, later, scope), hasCode("revision-conflict"));
  assert.equal((await b.services.executionHistoryRepository.readCurrent()).length, 1);
});

test("native request success followed by abort rolls back Focus, History, revision and receipt", async t => {
  const f = executionFixture(t), a = f.make(), scope = f.authority();
  await f.seed(a);
  const active = await a.focus.start(4, sessionId, stamp, scope);
  const history = a.services.executionHistoryRepository;
  const before = history.revision!.authorityOf(await history.readCurrent());
  const add = IDBObjectStore.prototype.add;
  t.mock.method(IDBObjectStore.prototype, "add", function(this: IDBObjectStore, ...args: Parameters<typeof add>) {
    const request = add.apply(this, args);
    if (args[0]?.collection === "execution-history") request.addEventListener("success", () => this.transaction.abort());
    return request;
  });
  await assert.rejects(a.focus.transition(active, complete, later, scope), hasCode("aborted"));
  t.mock.restoreAll();
  const b = f.make();
  assert.deepEqual(await b.focus.read(scope), active);
  assert.equal(await b.focus.reconcile(sessionId, scope), null);
  const records = await b.services.executionHistoryRepository.readCurrent();
  assert.deepEqual(records, []);
  assert.deepEqual(b.services.executionHistoryRepository.revision!.authorityOf(records), before);
});

test("lost Focus confirmation recovers read-only after reopen without duplicate History", async t => {
  const f = executionFixture(t), a = f.make(), scope = f.authority();
  await f.seed(a);
  const active = await a.focus.start(4, sessionId, stamp, scope);
  const transaction = a.database.transaction.bind(a.database);
  t.mock.method(a.database, "transaction", async <T>(mode: "readonly" | "readwrite", work: (tx: LocalTransaction<T>) => void) => {
    await transaction(mode, work);
    throw new Error("Synthetic lost confirmation");
  });
  assert.deepEqual(await a.focus.transition(active, complete, later, scope), { status: "unknown", sessionId });
  a.close();
  const b = f.make();
  const receipt = await b.focus.reconcile(sessionId, scope);
  assert.ok(receipt?.event);
  assert.deepEqual(await b.focus.readFinalizations(scope), [receipt]);
  assert.equal(await b.focus.read(scope), null);
  assert.deepEqual(await b.services.executionHistoryRepository.readCurrent(), [receipt.event]);
});

test("Focus rejects retired callbacks and foreign snapshots through A to B to A", async t => {
  const f = executionFixture(t), a = f.make(), b = f.make(localB);
  const previousA = f.authority(), scopeB = f.authority(localB), nextA = f.authority();
  await f.seed(a);
  await f.seed(b);
  const active = await a.focus.start(4, sessionId, stamp, previousA);
  previousA.retire();
  assert.equal(await b.focus.read(scopeB), null);
  await assert.rejects(a.focus.transition(active, complete, later, previousA), /retired workspace/);
  await assert.rejects(b.focus.transition(active, complete, later, scopeB));
  assert.deepEqual(await a.focus.read(nextA), active);
  assert.deepEqual(await b.services.executionHistoryRepository.readCurrent(), []);
});

test("local Focus ignores synthetic legacy timers and does not access network", async t => {
  const f = executionFixture(t), a = f.make(), scope = f.authority();
  const key = focusSessionStorageKey("synthetic-account");
  const fixture = JSON.stringify(createFocusSession(4, "synthetic-account", stamp, sessionId));
  const storage = new Map([[key, fixture]]);
  const localStorage = {
    getItem: t.mock.fn((key: string) => storage.get(key) ?? null),
    removeItem: t.mock.fn((key: string) => storage.delete(key)),
  };
  const prior = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: localStorage });
  t.after(() => {
    if (prior) Object.defineProperty(globalThis, "localStorage", prior);
    else Reflect.deleteProperty(globalThis, "localStorage");
  });
  const fetch = t.mock.method(globalThis, "fetch", async () => { throw new Error("unexpected network"); });
  await f.seed(a);
  assert.equal(await a.focus.read(scope), null);
  assert.equal(await a.focus.reconcile(sessionId, scope), null);
  assert.deepEqual(await a.services.executionHistoryRepository.readCurrent(), []);
  assert.equal(storage.get(key), fixture);
  assert.equal(localStorage.getItem.mock.callCount() + localStorage.removeItem.mock.callCount(), 0);
  assert.equal(fetch.mock.callCount(), 0);
});
