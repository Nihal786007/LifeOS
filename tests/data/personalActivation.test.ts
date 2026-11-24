import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { IDBObjectStore } from "fake-indexeddb";
import { indexedFixture } from "./localIndexedDBFixtures.ts";
import { PersonalRegistry } from "../../src/personal/personalRegistry.ts";
import { exportWorkspaceArchive } from "../../src/data/recovery/workspaceArchive.ts";
import { workspaceKey } from "../../src/workspace/workspaceIdentity.ts";

const instant = "2026-11-24T00:00:00Z";
const done = async () => undefined;

async function setup(t: TestContext) {
  const { factory } = indexedFixture(t);
  const registry = new PersonalRegistry(factory);
  const source = await registry.startFresh();
  assert.ok(source.workspace);
  t.after(() => source.workspace?.close());
  const authority = { key: workspaceKey(source.workspace.database.identity), assertCurrent() {} };
  await source.workspace.services.captureRepository.insert({ id: 77, text: "Synthetic source", createdAt: instant });
  return { registry, source, authority, factory,
    archive: await exportWorkspaceArchive(source.workspace.database, authority) };
}

test("verified candidate activates explicitly, survives reload, and returns without touching the original", async t => {
  const { registry, source, archive, factory, authority } = await setup(t);
  const candidate = await registry.prepareRestore(archive, source.selection);
  assert.deepEqual(await registry.read(), source.selection);
  await source.workspace!.services.captureRepository.insert({ id: 78, text: "Original only", createdAt: instant });
  const beforeSwitch = JSON.parse(await exportWorkspaceArchive(source.workspace!.database, authority)).data;
  const active = await registry.activate(candidate, () => source.workspace!.settle());
  assert.equal(active.previous, source.selection.active);
  const reopened = await new PersonalRegistry(factory).reopen();
  t.after(() => reopened.workspace?.close());
  assert.equal(reopened.selection.active, active.active);
  assert.deepEqual((await reopened.workspace!.services.captureRepository.initialize()).map(row => row.id), [77]);
  const back = await registry.usePrevious(active, done);
  assert.equal(back.active, source.selection.active);
  assert.deepEqual(JSON.parse(await exportWorkspaceArchive(source.workspace!.database, authority)).data, beforeSwitch);
});

test("an interrupted selector write retains the older selection and verified candidate", async t => {
  const { registry, source, archive, factory } = await setup(t);
  const candidate = await registry.prepareRestore(archive, source.selection);
  const put = IDBObjectStore.prototype.put;
  t.mock.method(IDBObjectStore.prototype, "put", function(this: IDBObjectStore, ...args: Parameters<typeof put>) {
    const request = put.apply(this, args);
    if (this.name === "selection") request.addEventListener("success", () => this.transaction.abort());
    return request;
  });
  await assert.rejects(registry.activate(candidate, done));
  t.mock.restoreAll();
  const reopened = await new PersonalRegistry(factory).reopen();
  t.after(() => reopened.workspace?.close());
  assert.deepEqual(reopened.selection, source.selection);
  assert.equal((await registry.activate(candidate, done)).previous, source.selection.active);
});

test("selection waits for pending operations and refuses to switch on save failure", async t => {
  const { registry, source, archive } = await setup(t);
  const candidate = await registry.prepareRestore(archive, source.selection);
  let entered!: () => void, release!: () => void;
  const drainStarted = new Promise<void>(resolve => { entered = resolve; });
  const drained = new Promise<void>(resolve => { release = resolve; });
  await assert.rejects(registry.activate(candidate, async () => { throw Error("Synthetic write failure"); }));
  const switching = registry.activate(candidate, async () => { entered(); await drained; });
  await drainStarted;
  assert.deepEqual(await registry.read(), source.selection);
  release();
  assert.equal((await switching).previous, source.selection.active);
});

test("competing tabs and reused restore confirmations cannot overwrite a newer selection", async t => {
  const { registry, source, archive, factory } = await setup(t);
  const other = new PersonalRegistry(factory);
  const [first, second] = await Promise.all([
    registry.prepareRestore(archive, source.selection), other.prepareRestore(archive, source.selection),
  ]);
  assert.notDeepEqual(first.identity, second.identity);
  const results = await Promise.allSettled([registry.activate(first, done), other.activate(second, done)]);
  assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
  const saved = await registry.read();
  assert.equal(saved.revision, source.selection.revision + 1);
  await assert.rejects(registry.activate(structuredClone(first), done));
  await assert.rejects(registry.activate(first, done));
  assert.deepEqual(await registry.read(), saved);
});

test("invalid or interrupted backup preparation leaves the selection and source untouched", async t => {
  const { registry, source, archive, factory } = await setup(t);
  const before = (await factory.databases()).length;
  await assert.rejects(registry.prepareRestore("{}", source.selection));
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(registry.prepareRestore(archive, source.selection, controller.signal));
  assert.equal((await factory.databases()).length, before);
  assert.deepEqual(await registry.read(), source.selection);
});

test("first-run restore stays inactive until explicit confirmation", async t => {
  const { archive } = await setup(t);
  const f = indexedFixture(t), registry = new PersonalRegistry(f.factory);
  const { selection } = await registry.reopen();
  const candidate = await registry.prepareRestore(archive, selection);
  assert.equal((await registry.read()).active, null);
  assert.equal((await registry.activate(candidate, done)).previous, null);
  const reopened = await registry.reopen();
  t.after(() => reopened.workspace?.close());
  assert.equal((await reopened.workspace!.services.captureRepository.initialize())[0].id, 77);
});
