import assert from "node:assert/strict";
import test from "node:test";
import { IDBObjectStore, forceCloseDatabase } from "fake-indexeddb";
import { cloudWorkspaceIdentity } from "../../src/workspace/workspaceIdentity.ts";
import type { WorkspaceIdentity } from "../../src/workspace/workspaceIdentity.ts";
import { LocalWorkspaceDatabase, LOCAL_SCHEMA_VERSION, localDatabaseName } from "../../src/data/local/localWorkspaceDatabase.ts";
import { openLocalConnection } from "../../src/data/local/indexedDBConnection.ts";
import { LocalStorageError } from "../../src/data/local/localStorageError.ts";
import { indexedFixture, localA, localB, nativeTransaction, putRecord, readRecord } from "./localIndexedDBFixtures.ts";

const hasCode = (code: string) => (error: unknown) => error instanceof LocalStorageError && error.code === code;

test("native schema creation records version and owner in a stable version-independent database name", async t => {
  const f = indexedFixture(t); const db = f.database(); await db.open();
  const native = await f.native();
  assert.equal(native.version, LOCAL_SCHEMA_VERSION);
  assert.deepEqual([...native.objectStoreNames], ["metadata", "records"]);
  const owner = await nativeTransaction<unknown>(native, "metadata", "readonly", (tx, result) => {
    const request = tx.objectStore("metadata").get("workspace"); request.onsuccess = () => result(request.result);
  });
  assert.deepEqual(owner, { key: "workspace", owner: "local:11111111-1111-4111-8111-111111111111", version: LOCAL_SCHEMA_VERSION });
  assert.equal(localDatabaseName(localA), localDatabaseName({ ...localA }));
});

test("committed records survive closing and reopening a different storage instance", async t => {
  const f = indexedFixture(t); const first = f.database(); await putRecord(first, { title: "Synthetic" }); first.close();
  assert.deepEqual(await readRecord(f.database()), { title: "Synthetic" });
});

test("transactional get, add, put, list and exact delete preserve unrelated keys and collections", async t => {
  const f = indexedFixture(t); const db = f.database();
  await db.transaction<void>("readwrite", tx => { tx.add("synthetic", "1", "first"); tx.add("synthetic", "2", "keep"); tx.add("other", "1", "other"); });
  await putRecord(db, "updated"); assert.equal(await readRecord(db), "updated");
  await db.transaction<void>("readwrite", tx => tx.remove("synthetic", "1"));
  assert.equal(await readRecord(db), undefined); assert.equal(await readRecord(db, "synthetic", "2"), "keep");
  assert.equal(await readRecord(db, "other", "1"), "other");
});

test("missing keys and empty collections are explicit, without creating placeholder rows", async t => {
  const f = indexedFixture(t); const db = f.database();
  assert.equal(await readRecord(db), undefined);
  assert.deepEqual(await db.transaction("readonly", tx => tx.list("synthetic", rows => tx.result(rows))), []);
});

test("explicit abort rolls back every write and publishes no successful change", async t => {
  const f = indexedFixture(t); const db = f.database(); let events = 0; db.subscribe("synthetic", () => events++);
  await assert.rejects(db.transaction("readwrite", tx => { tx.put("synthetic", "1", "not saved"); tx.put("synthetic", "2", "not saved"); tx.abort(); }), hasCode("aborted"));
  assert.equal(await readRecord(db), undefined); assert.equal(await readRecord(db, "synthetic", "2"), undefined); assert.equal(events, 0);
});

test("request success followed by abort never produces a successful write acknowledgement", async t => {
  const f = indexedFixture(t); const db = f.database(); await db.open(); let requestSucceeded = false;
  const original = IDBObjectStore.prototype.add;
  t.mock.method(IDBObjectStore.prototype, "add", function(this: IDBObjectStore, ...args: Parameters<typeof original>) {
    const request = original.apply(this, args);
    if (this.name === "records") request.addEventListener("success", () => { requestSucceeded = true; this.transaction.abort(); });
    return request;
  });
  await assert.rejects(db.transaction("readwrite", tx => tx.add("synthetic", "1", "not committed")), hasCode("aborted"));
  assert.equal(requestSucceeded, true); assert.equal(await readRecord(db), undefined);
});

test("duplicate native keys reject and atomically roll back earlier batch changes", async t => {
  const f = indexedFixture(t); const db = f.database(); await putRecord(db, "existing");
  await assert.rejects(db.transaction("readwrite", tx => { tx.add("synthetic", "2", "rollback"); tx.add("synthetic", "1", "duplicate"); }), hasCode("constraint"));
  assert.equal(await readRecord(db), "existing"); assert.equal(await readRecord(db, "synthetic", "2"), undefined);
});

test("quota failures retain their category and never expose raw private error text", async t => {
  const f = indexedFixture(t); const db = f.database(); await db.open();
  const original = IDBObjectStore.prototype.put;
  t.mock.method(IDBObjectStore.prototype, "put", function(this: IDBObjectStore, ...args: Parameters<typeof original>) {
    if (this.name === "records") throw new DOMException("Synthetic private value", "QuotaExceededError");
    return original.apply(this, args);
  });
  await assert.rejects(putRecord(db, "not saved"), error => {
    assert.ok(hasCode("quota-exceeded")(error)); assert.doesNotMatch(String(error), /Synthetic private value/); return true;
  });
  assert.equal(await readRecord(db), undefined);
});

test("structured-clone failures abort instead of acknowledging a save", async t => {
  const f = indexedFixture(t); const db = f.database();
  await assert.rejects(putRecord(db, { unsafe: () => undefined }), hasCode("invalid-record"));
  assert.equal(await readRecord(db), undefined);
});

test("an exception inside a request callback aborts the whole transaction safely", async t => {
  const f = indexedFixture(t); const db = f.database();
  await assert.rejects(db.transaction("readwrite", tx => {
    tx.put("synthetic", "1", "rollback"); tx.get("synthetic", "1", () => { throw new Error("Synthetic private detail"); });
  }), error => { assert.ok(hasCode("transaction-failed")(error)); assert.doesNotMatch(String(error), /private detail/); return true; });
  assert.equal(await readRecord(db), undefined);
});

test("async transaction work is rejected before its queued changes can commit", async t => {
  const f = indexedFixture(t); const db = f.database();
  await assert.rejects(db.transaction("readwrite", async tx => { tx.put("synthetic", "1", "rollback"); await Promise.resolve(); }), hasCode("invalid-transaction"));
  assert.equal(await readRecord(db), undefined);
});

test("async get/list callbacks are rejected rather than risking transaction auto-commit", async t => {
  const f = indexedFixture(t); const db = f.database();
  await assert.rejects(db.transaction("readwrite", tx => tx.get("synthetic", "1", async () => { await Promise.resolve(); })), hasCode("invalid-transaction"));
  await assert.rejects(db.transaction("readwrite", tx => tx.list("synthetic", async () => { await Promise.resolve(); })), hasCode("invalid-transaction"));
});

test("read-only transactions cannot mutate records", async t => {
  const f = indexedFixture(t); const db = f.database();
  await assert.rejects(db.transaction("readonly", tx => tx.put("synthetic", "1", "no")), hasCode("invalid-transaction"));
  assert.equal(await readRecord(db), undefined);
});

test("local A/B use separate databases and the same record key cannot cross owners", async t => {
  const f = indexedFixture(t); const a = f.database(localA); const b = f.database(localB);
  await putRecord(a, "A"); assert.equal(await readRecord(b), undefined);
  await putRecord(b, "B"); assert.equal(await readRecord(a), "A");
  await b.transaction("readwrite", tx => tx.remove("synthetic", "1")); assert.equal(await readRecord(a), "A");
});

test("cloud tags, bare UUID strings and malformed namespaces cannot select local storage", () => {
  for (const identity of [cloudWorkspaceIdentity("11111111-1111-4111-8111-111111111111"),
    "11111111-1111-4111-8111-111111111111", "cloud:11111111-1111-4111-8111-111111111111", { kind: "local", workspaceId: "../cloud" }]) {
    assert.throws(() => new LocalWorkspaceDatabase(identity as WorkspaceIdentity));
  }
});

test("mutating the caller's identity object cannot relabel an opened database", async t => {
  const f = indexedFixture(t); const identity = { kind: "local" as const, workspaceId: "11111111-1111-4111-8111-111111111111" };
  const db = f.database(identity); identity.workspaceId = "22222222-2222-4222-8222-222222222222";
  await putRecord(db, "A"); assert.equal(await readRecord(f.database(localB)), undefined);
  assert.equal(db.name, localDatabaseName(localA)); assert.ok(Object.isFrozen(db.identity));
});

test("invalid collection names and record keys fail without changing existing data", async t => {
  const f = indexedFixture(t); const db = f.database(); await putRecord(db, "keep");
  await assert.rejects(db.transaction("readwrite", tx => tx.put("../other", "1", "no")), hasCode("invalid-record"));
  await assert.rejects(db.transaction("readwrite", tx => tx.put("synthetic", "", "no")), hasCode("invalid-record"));
  assert.equal(await readRecord(db), "keep");
});

test("missing IndexedDB and security-denied opening report storage unavailable", async t => {
  const f = indexedFixture(t);
  const original = Object.getOwnPropertyDescriptor(globalThis, "indexedDB");
  Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: undefined });
  try { await assert.rejects(new LocalWorkspaceDatabase(localA).open(), hasCode("unavailable")); }
  finally { if (original) Object.defineProperty(globalThis, "indexedDB", original); else Reflect.deleteProperty(globalThis, "indexedDB"); }
  await assert.rejects(f.database(localA, { factory: { open: () => { throw new DOMException("denied", "SecurityError"); } } as unknown as IDBFactory }).open(), hasCode("unavailable"));
});

test("wrong owner metadata is rejected without rewriting or deleting it", async t => {
  const f = indexedFixture(t); const raw = await f.native(undefined, 1, (db, tx) => {
    db.createObjectStore("metadata", { keyPath: "key" });
    db.createObjectStore("records", { keyPath: ["collection", "id"] }).createIndex("by-collection", "collection");
    tx.objectStore("metadata").add({ key: "workspace", owner: "local:wrong-owner", version: 1 });
  });
  raw.close();
  await assert.rejects(f.database().open(), hasCode("schema-mismatch"));
  const reopened = await f.native(undefined, 1);
  const stored = await nativeTransaction<{ owner: string }>(reopened, "metadata", "readonly", (tx, result) => {
    const req = tx.objectStore("metadata").get("workspace"); req.onsuccess = () => result(req.result);
  });
  assert.equal(stored.owner, "local:wrong-owner");
});

test("an existing incompatible schema fails closed instead of auto-repairing stores", async t => {
  const f = indexedFixture(t); const raw = await f.native(undefined, 1, db => { db.createObjectStore("unrelated"); });
  raw.close();
  await assert.rejects(f.database().open(), hasCode("schema-mismatch"));
  assert.deepEqual([...raw.objectStoreNames], ["unrelated"]);
});

test("wrong metadata key path is rejected even if the owner row looks valid", async t => {
  const f = indexedFixture(t);
  const raw = await f.native(undefined, 1, (db, tx) => {
    db.createObjectStore("metadata");
    db.createObjectStore("records", { keyPath: ["collection", "id"] }).createIndex("by-collection", "collection");
    tx.objectStore("metadata").put({ key: "workspace", owner: "local:11111111-1111-4111-8111-111111111111", version: 1 }, "workspace");
  });
  raw.close();
  await assert.rejects(f.database().open(), hasCode("schema-mismatch"));
});

test("future database versions reject old application code without downgrade or reset", async t => {
  const f = indexedFixture(t); const raw = await f.native(undefined, LOCAL_SCHEMA_VERSION + 1, db => { db.createObjectStore("keep"); });
  await assert.rejects(f.database().open(), hasCode("version-mismatch")); assert.equal(raw.version, LOCAL_SCHEMA_VERSION + 1);
});

test("failed native upgrade rolls back schema and records from the previous version", async t => {
  const f = indexedFixture(t); const name = localDatabaseName(localA);
  const old = await f.native(name, 1, db => { db.createObjectStore("keep"); });
  await nativeTransaction<void>(old, "keep", "readwrite", tx => { tx.objectStore("keep").put("synthetic", "1"); }); old.close();
  const next = openLocalConnection({ factory: f.factory, name, version: 2, upgrade: db => {
    db.createObjectStore("rollback"); throw new Error("Synthetic upgrade failure");
  }, onRetired: () => undefined, onUnexpectedClose: () => undefined });
  await assert.rejects(next.promise, hasCode("schema-mismatch"));
  const check = await f.native(name, 1); assert.equal(check.objectStoreNames.contains("rollback"), false);
  const value = await nativeTransaction<unknown>(check, "keep", "readonly", (tx, result) => {
    const req = tx.objectStore("keep").get("1"); req.onsuccess = () => result(req.result);
  }); assert.equal(value, "synthetic");
});

test("blocked upgrade rejects promptly and its abandoned request cannot upgrade later", async t => {
  const f = indexedFixture(t); const name = localDatabaseName(localA); const old = await f.native(name, 1, db => { db.createObjectStore("keep"); });
  const next = openLocalConnection({ factory: f.factory, name, version: 2, upgrade: db => { db.createObjectStore("must-not-exist"); },
    onRetired: () => undefined, onUnexpectedClose: () => undefined });
  await assert.rejects(next.promise, hasCode("blocked")); old.close();
  const check = await f.native(name, 1); assert.equal(check.version, 1); assert.equal(check.objectStoreNames.contains("must-not-exist"), false);
});

test("asynchronous native upgrade callbacks abort instead of committing an incomplete schema", async t => {
  const f = indexedFixture(t); const name = localDatabaseName(localA);
  const old = await f.native(name, 1, db => { db.createObjectStore("keep"); }); old.close();
  const next = openLocalConnection({ factory: f.factory, name, version: 2, upgrade: async db => {
    db.createObjectStore("rollback"); await Promise.resolve();
  }, onRetired: () => undefined, onUnexpectedClose: () => undefined });
  await assert.rejects(next.promise, hasCode("invalid-transaction"));
  assert.equal((await f.native(name, 1)).objectStoreNames.contains("rollback"), false);
});

test("an unresponsive open times out and its late connection is closed using a deterministic clock", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const request = {} as IDBOpenDBRequest;
  const opening = openLocalConnection({ factory: { open: () => request } as unknown as IDBFactory,
    name: localDatabaseName(localA), version: 1, upgrade: () => undefined,
    onRetired: () => undefined, onUnexpectedClose: () => undefined });
  const rejected = assert.rejects(opening.promise, hasCode("open-timeout"));
  t.mock.timers.tick(10_000); await rejected;
  let closes = 0;
  Object.defineProperty(request, "result", { value: { close: () => closes++ } });
  request.onsuccess?.call(request, new Event("success")); assert.equal(closes, 1);
});

test("versionchange retires an old connection so an external upgrade is not blocked", async t => {
  const f = indexedFixture(t); const db = f.database(); await putRecord(db, "preserved");
  const future = await f.native(db.name, LOCAL_SCHEMA_VERSION + 1); assert.equal(future.version, LOCAL_SCHEMA_VERSION + 1);
  await assert.rejects(readRecord(db), hasCode("closed"));
  const value = await nativeTransaction<unknown>(future, "records", "readonly", (tx, result) => {
    const req = tx.objectStore("records").get(["synthetic", "1"]); req.onsuccess = () => result(req.result.value);
  }); assert.equal(value, "preserved");
});

test("unexpected native connection closure retires storage and rejects subsequent operations", async t => {
  const f = indexedFixture(t); const db = f.database(); await db.open();
  // 6.2.8's declaration incorrectly names the constructor; its implementation
  // and upstream example take an instance. Keep this correction test-local.
  (forceCloseDatabase as unknown as (database: IDBDatabase) => void)([...f.connections][0]);
  await assert.rejects(readRecord(db), error => hasCode("closed")(error) || hasCode("transaction-failed")(error));
});

test("close is terminal but does not delete committed data", async t => {
  const f = indexedFixture(t); const db = f.database(); await putRecord(db, "keep"); db.close(); db.close();
  await assert.rejects(db.open(), hasCode("closed")); assert.equal(await readRecord(f.database()), "keep");
});

test("graceful close allows an already active transaction to finish without authorizing another", async t => {
  const f = indexedFixture(t); const db = f.database();
  await db.transaction("readwrite", tx => { tx.put("synthetic", "1", "committed before close completes"); db.close(); });
  await assert.rejects(putRecord(db, "no"), hasCode("closed"));
  assert.equal(await readRecord(f.database()), "committed before close completes");
});

test("closing during opening rejects and closes the eventual abandoned connection", async t => {
  const f = indexedFixture(t); const db = f.database(); const opening = db.open(); db.close();
  await assert.rejects(opening, hasCode("closed"));
  await f.native(db.name, 1, raw => { raw.createObjectStore("synthetic"); });
});

test("concurrent clients serialize native read-modify-write transactions without lost updates", async t => {
  const f = indexedFixture(t); const a = f.database(); const b = f.database(); await putRecord(a, 0);
  const increment = (db: LocalWorkspaceDatabase) => db.transaction("readwrite", tx => tx.get("synthetic", "1", value => tx.put("synthetic", "1", Number(value) + 1)));
  await Promise.all([increment(a), increment(b), increment(a), increment(b)]); assert.equal(await readRecord(a), 4);
});

test("observers run only after transaction completion and observer exceptions cannot falsify a save", async t => {
  const f = indexedFixture(t); const db = f.database(); let committed = false;
  const stop = db.subscribe("synthetic", () => { committed = true; throw new Error("Synthetic observer failure"); });
  await putRecord(db, "saved"); assert.equal(committed, true); stop(); assert.equal(await readRecord(db), "saved");
});

test("BroadcastChannel invalidation contains no records and untrusted messages grant no data access", async t => {
  const f = indexedFixture(t); let receive: EventListener | undefined; const messages: unknown[] = [];
  let closed = 0; let notifications = 0;
  const channel = {
    postMessage: (message: unknown) => messages.push(message), close: () => { closed++; },
    addEventListener: (_type: string, listener: EventListenerOrEventListenerObject) => { receive = listener as EventListener; },
    removeEventListener: () => undefined,
  } as Pick<BroadcastChannel, "postMessage" | "close" | "addEventListener" | "removeEventListener">;
  const db = f.database(localA, { channelFactory: name => { assert.equal(name, localDatabaseName(localA)); return channel; } });
  db.subscribe("synthetic", () => notifications++); await putRecord(db, { text: "Synthetic record, not notification content" });
  assert.deepEqual(messages, [{ collection: "synthetic" }]); assert.equal(notifications, 1);
  receive?.(new MessageEvent("message", { data: { collection: "synthetic", ignored: "untrusted" } }));
  receive?.(new MessageEvent("message", { data: { collection: "../foreign" } }));
  assert.equal(notifications, 2); assert.deepEqual(await readRecord(db), { text: "Synthetic record, not notification content" });
  assert.equal(await readRecord(f.database(localB)), undefined); db.close(); assert.equal(closed, 1);
});

test("unavailable notification channels cannot turn a committed write into a failure", async t => {
  const f = indexedFixture(t); const db = f.database(localA, { channelFactory: () => { throw new DOMException("Synthetic denied", "SecurityError"); } });
  await putRecord(db, "saved"); assert.equal(await readRecord(db), "saved");
});
