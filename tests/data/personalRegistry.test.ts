import test from "node:test";
import assert from "node:assert/strict";
import { IDBObjectStore } from "fake-indexeddb";
import { readFileSync } from "node:fs";
import { indexedFixture, localA, nativeTransaction } from "./localIndexedDBFixtures.ts";
import { PersonalRegistry } from "../../src/personal/personalRegistry.ts";
import { localDatabaseName, LocalWorkspaceDatabase } from "../../src/data/local/localWorkspaceDatabase.ts";
import { cloudWorkspaceIdentity } from "../../src/workspace/workspaceIdentity.ts";

const name = "lifeos-personal-selection-v1";
const hasCode = (code: string) => (error: unknown) =>
  typeof error === "object" && error !== null && "code" in error && error.code === code;

test("first run requires a choice and reopening preserves identity and records", async t => {
  const f = indexedFixture(t), registry = new PersonalRegistry(f.factory);
  assert.equal((await registry.reopen()).workspace, null);
  const first = await registry.startFresh();
  assert.ok(first.workspace && first.selection.active);
  await first.workspace.services.captureRepository.insert({ id: 91, text: "Synthetic", createdAt: "2026-11-24T00:00:00Z" });
  first.workspace.close();
  const reopened = await new PersonalRegistry(f.factory).reopen();
  t.after(() => reopened.workspace?.close());
  assert.deepEqual(reopened.selection, first.selection);
  assert.deepEqual((await reopened.workspace!.services.captureRepository.initialize()).map(row => row.id), [91]);
});

test("concurrent start requests reserve and open the same workspace", async t => {
  const f = indexedFixture(t), a = new PersonalRegistry(f.factory), b = new PersonalRegistry(f.factory);
  const [first, second] = await Promise.all([a.startFresh(), b.startFresh()]);
  t.after(() => { first.workspace?.close(); second.workspace?.close(); });
  assert.equal(first.selection.active, second.selection.active);
  assert.equal(first.selection.revision, 2);
  assert.equal((await f.factory.databases()).filter(row => row.name?.startsWith("lifeos-universal-local-")).length, 1);
});

test("aborted publication leaves the exact reservation for recovery", async t => {
  const f = indexedFixture(t), registry = new PersonalRegistry(f.factory);
  const put = IDBObjectStore.prototype.put;
  t.mock.method(IDBObjectStore.prototype, "put", function (this: IDBObjectStore, ...args: Parameters<typeof put>) {
    const request = put.apply(this, args);
    if (this.name === "selection" && args[0]?.active) request.addEventListener("success", () => this.transaction.abort());
    return request;
  });
  await assert.rejects(registry.startFresh(), hasCode("aborted"));
  t.mock.restoreAll();
  const reservation = (await registry.read()).creating;
  assert.ok(reservation);
  const reopened = await registry.reopen();
  t.after(() => reopened.workspace?.close());
  assert.equal(reopened.selection.active, reservation.id);
});

test("missing selected database never becomes an empty replacement", async t => {
  const f = indexedFixture(t), registry = new PersonalRegistry(f.factory);
  await registry.reopen();
  const db = await f.native(name);
  const record = { version: 1, revision: 7, active: "11111111-1111-4111-8111-111111111111", creating: null, previous: null };
  await nativeTransaction(db, "selection", "readwrite", tx => { tx.objectStore("selection").put(record, "current"); });
  db.close();
  await assert.rejects(registry.reopen(), hasCode("schema-mismatch"));
  assert.deepEqual(await registry.read(), record);
  assert.equal((await f.factory.databases()).some(row => row.name === localDatabaseName(localA)), false);
});

test("missing and incompatible selector metadata fail closed", async t => {
  const f = indexedFixture(t), registry = new PersonalRegistry(f.factory);
  await registry.reopen();
  const db = await f.native(name);
  await nativeTransaction(db, "selection", "readwrite", tx => { tx.objectStore("selection").delete("current"); });
  await assert.rejects(registry.reopen(), hasCode("schema-mismatch"));
  await nativeTransaction(db, "selection", "readwrite", tx => { tx.objectStore("selection").put({ version: 9 }, "current"); });
  await assert.rejects(registry.startFresh(), hasCode("schema-mismatch"));
  db.close();
});

test("opening Personal Mode directly cannot upgrade a workspace from an older schema", async t => {
  const f = indexedFixture(t), registry = new PersonalRegistry(f.factory);
  if (localA.kind !== "local") throw Error("Expected the disposable local workspace identity");
  await registry.reopen();
  const previous = await f.native(localDatabaseName(localA), 1,
    db => db.createObjectStore("synthetic-original").add("untouched", "proof"));
  previous.close();
  const selection = await f.native(name);
  const saved = { version: 1, revision: 7, active: localA.workspaceId, creating: null, previous: null };
  await nativeTransaction(selection, "selection", "readwrite", tx => tx.objectStore("selection").put(saved, "current"));
  selection.close();
  await assert.rejects(registry.reopen(), hasCode("schema-mismatch"));
  assert.deepEqual(await registry.read(), saved);
  const unchanged = await f.native(localDatabaseName(localA));
  assert.equal(unchanged.version, 1);
  assert.equal(await nativeTransaction(unchanged, "synthetic-original", "readonly", (tx, finish) => {
    const request = tx.objectStore("synthetic-original").get("proof");
    request.onsuccess = () => finish(request.result);
  }), "untouched");
  unchanged.close();
});

test("storage denial fails closed and startup cannot use a cloud identity or fetch", async t => {
  const f = indexedFixture(t);
  const fetch = t.mock.method(globalThis, "fetch", async () => { throw Error("Unexpected network"); });
  const denied = { open() { throw new DOMException("Synthetic denied", "SecurityError"); } } as unknown as IDBFactory;
  await assert.rejects(new PersonalRegistry(denied).reopen(), hasCode("unavailable"));
  const local = await new PersonalRegistry(f.factory).startFresh();
  t.after(() => local.workspace?.close());
  assert.equal(local.workspace!.database.identity.kind, "local");
  assert.throws(() => new LocalWorkspaceDatabase(cloudWorkspaceIdentity(local.selection.active!)));
  assert.equal(fetch.mock.callCount(), 0);
});

test("Personal startup has a separate entrypoint and the authenticated startup retains AuthDataBoundary", () => {
  const cloud = readFileSync(new URL("../../src/providers/AppProviders.tsx", import.meta.url), "utf8");
  const local = readFileSync(new URL("../../personal-app/main.tsx", import.meta.url), "utf8");
  assert.ok(cloud.includes("<AuthDataBoundary>"));
  assert.ok(local.includes("PersonalStartup") && !local.includes("AppProviders"));
});
