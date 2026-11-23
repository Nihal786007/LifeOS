import assert from "node:assert/strict";
import test from "node:test";
import { IDBObjectStore } from "fake-indexeddb";
import { IndexedDBCaptureRepository } from "../../src/data/local/indexedDBCaptureRepository.ts";
import { LocalStorageError } from "../../src/data/local/localStorageError.ts";
import type { Capture } from "../../src/shared/types";
import type { CaptureRepositoryEvent } from "../../src/data/captures/asyncCaptureRepository";
import { indexedFixture, localA, localB } from "./localIndexedDBFixtures.ts";

const capture = (id = 1, text = "Synthetic capture"): Capture => ({ id, text, createdAt: "2026-01-01T00:00:00.000Z" });
const hasCode = (code: string) => (error: unknown) => error instanceof LocalStorageError && error.code === code;

test("canonical Capture port supports initialize, prepend, current reads and exact deletion", async t => {
  const f = indexedFixture(t); const repo = new IndexedDBCaptureRepository(f.database()); t.after(() => repo.dispose());
  const phases: string[] = []; assert.deepEqual(await repo.initialize(phase => phases.push(phase)), []);
  await repo.insert(capture(1)); await repo.insert(capture(2, "Newest insertion"));
  assert.deepEqual((await repo.initialize()).map(row => row.id), [2, 1]);
  await repo.delete(1); assert.deepEqual(await repo.initialize(), [capture(2, "Newest insertion")]);
  assert.deepEqual(phases, ["opening"]);
});

test("Capture content, timestamps and structured extras survive disposal, close and reopen", async t => {
  const f = indexedFixture(t); const db = f.database(); const repo = new IndexedDBCaptureRepository(db);
  const row = { ...capture(), metadata: { tags: ["synthetic"], numeric: 0 }, untouched: true };
  await repo.insert(row); repo.dispose(); db.close();
  const reopened = new IndexedDBCaptureRepository(f.database()); t.after(() => reopened.dispose());
  assert.deepEqual(await reopened.initialize(), [row]);
});

test("duplicate Capture insert rejects instead of silently replacing an exact identity", async t => {
  const f = indexedFixture(t); const repo = new IndexedDBCaptureRepository(f.database()); t.after(() => repo.dispose());
  await repo.insert(capture());
  await assert.rejects(repo.insert(capture(1, "Must not overwrite")), hasCode("constraint"));
  assert.deepEqual(await repo.initialize(), [capture()]);
});

test("deleting a missing Capture is a no-op and never selects another record", async t => {
  const f = indexedFixture(t); const repo = new IndexedDBCaptureRepository(f.database()); t.after(() => repo.dispose());
  await repo.insert(capture()); await repo.delete(999); assert.deepEqual(await repo.initialize(), [capture()]);
});

test("canonical ID zero is preserved while invalid or nonnumeric IDs fail safely", async t => {
  const f = indexedFixture(t); const repo = new IndexedDBCaptureRepository(f.database()); t.after(() => repo.dispose());
  await repo.insert(capture(0));
  for (const id of [-1, Number.NaN, Number.MAX_SAFE_INTEGER + 1, "0", 1.5]) {
    await assert.rejects(repo.delete(id as number), hasCode("invalid-record"));
  }
  assert.deepEqual(await repo.initialize(), [capture(0)]);
});

test("invalid Capture inputs and uncloneable extras never enter storage", async t => {
  const f = indexedFixture(t); const repo = new IndexedDBCaptureRepository(f.database()); t.after(() => repo.dispose());
  for (const row of [null, [], {}, { ...capture(), id: -1 }, { ...capture(), text: 9 },
    { ...capture(), createdAt: null }, { ...capture(), extra: () => undefined }]) {
    await assert.rejects(repo.insert(row as Capture), hasCode("invalid-record"));
  }
  assert.deepEqual(await repo.initialize(), []);
});

test("existing canonical string semantics are retained without inventing or normalizing dates", async t => {
  const f = indexedFixture(t); const repo = new IndexedDBCaptureRepository(f.database()); t.after(() => repo.dispose());
  const row = { ...capture(), text: "", createdAt: "legacy unknown date" };
  await repo.insert(row); assert.deepEqual(await repo.initialize(), [row]);
});

test("caller mutations during asynchronous initialization cannot change the captured write", async t => {
  const f = indexedFixture(t); const repo = new IndexedDBCaptureRepository(f.database()); t.after(() => repo.dispose());
  const row = { ...capture(), extras: { value: "original" } }; const pending = repo.insert(row);
  row.text = "mutated"; row.extras.value = "mutated"; await pending;
  assert.deepEqual(await repo.initialize(), [{ ...capture(), extras: { value: "original" } }]);
});

test("read results are detached from durable state", async t => {
  const f = indexedFixture(t); const repo = new IndexedDBCaptureRepository(f.database()); t.after(() => repo.dispose());
  await repo.insert(capture()); const rows = await repo.initialize(); rows[0].text = "mutated"; rows.length = 0;
  assert.deepEqual(await repo.initialize(), [capture()]);
});

test("insertion order remains stable even when supplied IDs and dates are not chronological", async t => {
  const f = indexedFixture(t); const repo = new IndexedDBCaptureRepository(f.database()); t.after(() => repo.dispose());
  await repo.insert({ ...capture(99), createdAt: "2099-01-01" }); await repo.insert({ ...capture(1), createdAt: "2000-01-01" });
  assert.deepEqual((await repo.initialize()).map(row => row.id), [1, 99]);
});

test("workspace B cannot read or delete A's same-ID Capture", async t => {
  const f = indexedFixture(t); const a = new IndexedDBCaptureRepository(f.database(localA));
  const b = new IndexedDBCaptureRepository(f.database(localB)); t.after(() => { a.dispose(); b.dispose(); });
  await a.insert(capture(1, "A")); assert.deepEqual(await b.initialize(), []);
  await b.insert(capture(1, "B")); await b.delete(1); assert.deepEqual(await a.initialize(), [capture(1, "A")]);
});

for (const [label, value] of [
  ["future format", { version: 2, order: 0, capture: capture() }],
  ["wrong identity", { version: 1, order: 0, capture: capture(2) }],
  ["invalid ordinal", { version: 1, order: -1, capture: capture() }],
] as const) {
  test(`corrupt Capture ${label} is reported without rewriting or deleting it`, async t => {
    const f = indexedFixture(t); const db = f.database(); const repo = new IndexedDBCaptureRepository(db); t.after(() => repo.dispose());
    await db.transaction("readwrite", tx => tx.put("captures", "1", value));
    await assert.rejects(repo.initialize(), hasCode("invalid-record"));
    const original = await db.transaction("readonly", tx => tx.get("captures", "1", row => tx.result(row)));
    assert.deepEqual(original, value);
  });
}

test("ambiguous duplicate order metadata fails closed instead of silently reordering data", async t => {
  const f = indexedFixture(t); const db = f.database(); const repo = new IndexedDBCaptureRepository(db); t.after(() => repo.dispose());
  await db.transaction("readwrite", tx => {
    tx.add("captures", "1", { version: 1, order: 0, capture: capture(1) });
    tx.add("captures", "2", { version: 1, order: 0, capture: capture(2) });
  });
  await assert.rejects(repo.initialize(), hasCode("invalid-record"));
});

test("Capture order overflow rejects without changing existing records", async t => {
  const f = indexedFixture(t); const db = f.database(); const repo = new IndexedDBCaptureRepository(db); t.after(() => repo.dispose());
  await db.transaction("readwrite", tx => tx.add("captures", "1", { version: 1, order: Number.MAX_SAFE_INTEGER, capture: capture() }));
  await assert.rejects(repo.insert(capture(2)), hasCode("invalid-record")); assert.deepEqual(await repo.initialize(), [capture()]);
});

test("repository acknowledgement waits for commit and rejects an abort after request success", async t => {
  const f = indexedFixture(t); const repo = new IndexedDBCaptureRepository(f.database()); t.after(() => repo.dispose()); await repo.initialize();
  const original = IDBObjectStore.prototype.add;
  t.mock.method(IDBObjectStore.prototype, "add", function(this: IDBObjectStore, ...args: Parameters<typeof original>) {
    const request = original.apply(this, args);
    if (this.name === "records") request.addEventListener("success", () => this.transaction.abort());
    return request;
  });
  await assert.rejects(repo.insert(capture()), hasCode("aborted")); assert.deepEqual(await repo.initialize(), []);
});

test("repository quota failure rejects without removing previously committed captures", async t => {
  const f = indexedFixture(t); const repo = new IndexedDBCaptureRepository(f.database()); t.after(() => repo.dispose()); await repo.insert(capture());
  const original = IDBObjectStore.prototype.add;
  t.mock.method(IDBObjectStore.prototype, "add", function(this: IDBObjectStore, ...args: Parameters<typeof original>) {
    if (this.name === "records") throw new DOMException("Synthetic quota", "QuotaExceededError");
    return original.apply(this, args);
  });
  await assert.rejects(repo.insert(capture(2)), hasCode("quota-exceeded")); assert.deepEqual(await repo.initialize(), [capture()]);
});

test("concurrent repository clients prepend without lost records or duplicate identities", async t => {
  const f = indexedFixture(t); const a = new IndexedDBCaptureRepository(f.database()); const b = new IndexedDBCaptureRepository(f.database());
  t.after(() => { a.dispose(); b.dispose(); });
  await Promise.all([a.insert(capture(1)), b.insert(capture(2)), a.insert(capture(3))]);
  const rows = await a.initialize(); assert.equal(rows.length, 3); assert.equal(new Set(rows.map(row => row.id)).size, 3);
  assert.deepEqual(await b.initialize(), rows);
});

test("subscriptions re-read committed state across same-realm clients and return detached events", async t => {
  const f = indexedFixture(t); const a = new IndexedDBCaptureRepository(f.database()); const b = new IndexedDBCaptureRepository(f.database());
  t.after(() => { a.dispose(); b.dispose(); });
  let resolve!: () => void; const received = new Promise<void>(done => { resolve = done; });
  const stop = a.subscribe(event => { if (event.type === "captures" && event.captures.length === 1) {
    assert.equal(event.captures[0].id, 2); event.captures[0].text = "observer mutation"; resolve();
  } });
  await b.insert(capture(2)); await received; stop(); assert.deepEqual(await b.initialize(), [capture(2)]);
});

test("unsubscribe/dispose silence callbacks and disposal does not delete stored Captures", async t => {
  const f = indexedFixture(t); const db = f.database(); const repo = new IndexedDBCaptureRepository(db);
  await repo.insert(capture()); let calls = 0; const stop = repo.subscribe(() => calls++); stop(); repo.dispose();
  const other = new IndexedDBCaptureRepository(f.database()); t.after(() => other.dispose()); await other.insert(capture(2));
  assert.equal(calls, 0); await assert.rejects(repo.initialize(), hasCode("closed"));
  assert.deepEqual((await other.initialize()).map(row => row.id), [2, 1]);
});

test("disposing while a write is opening stops it before transaction dispatch", async t => {
  const f = indexedFixture(t); const db = f.database(); const repo = new IndexedDBCaptureRepository(db);
  const pending = repo.insert(capture()); repo.dispose(); await assert.rejects(pending, hasCode("closed"));
  const reopened = new IndexedDBCaptureRepository(db); t.after(() => reopened.dispose()); assert.deepEqual(await reopened.initialize(), []);
});

test("a retired A repository cannot be rebound to B and leaves A's stored records intact", async t => {
  const f = indexedFixture(t); const db = f.database(localA); const a = new IndexedDBCaptureRepository(db);
  const b = new IndexedDBCaptureRepository(f.database(localB)); t.after(() => { a.dispose(); b.dispose(); });
  await a.insert(capture(1, "A")); db.close(); await b.insert(capture(1, "B"));
  await assert.rejects(a.insert(capture(2)), hasCode("closed")); await assert.rejects(a.delete(1), hasCode("closed"));
  const reopened = new IndexedDBCaptureRepository(f.database(localA)); t.after(() => reopened.dispose());
  assert.deepEqual(await reopened.initialize(), [capture(1, "A")]); assert.deepEqual(await b.initialize(), [capture(1, "B")]);
});

test("subscription initialization failures emit a safe error event", async t => {
  const f = indexedFixture(t); const repo = new IndexedDBCaptureRepository(f.database(localA,
    { factory: { open: () => { throw new DOMException("Synthetic private denial", "SecurityError"); } } as unknown as IDBFactory }));
  t.after(() => repo.dispose());
  let receive!: (event: CaptureRepositoryEvent) => void; const received = new Promise<CaptureRepositoryEvent>(done => { receive = done; });
  repo.subscribe(receive); const event = await received; assert.equal(event.type, "error");
  if (event.type === "error") { assert.ok(hasCode("unavailable")(event.error)); assert.doesNotMatch(event.error.message, /private denial/); }
});

test("a throwing subscriber cannot convert a committed Capture insert into failure", async t => {
  const f = indexedFixture(t); const repo = new IndexedDBCaptureRepository(f.database()); t.after(() => repo.dispose());
  repo.subscribe(() => { throw new Error("Synthetic observer error"); });
  await repo.insert(capture()); assert.deepEqual(await repo.initialize(), [capture()]);
});

test("Capture operations require no Auth, SDK, fetch, model or cloud connection", async t => {
  let calls = 0; t.mock.method(globalThis, "fetch", () => { calls++; throw new Error("Network blocked"); });
  const f = indexedFixture(t); const repo = new IndexedDBCaptureRepository(f.database()); t.after(() => repo.dispose());
  await repo.insert(capture()); await repo.initialize(); await repo.delete(1); assert.equal(calls, 0);
});
