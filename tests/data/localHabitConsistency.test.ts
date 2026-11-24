import test from "node:test";
import assert from "node:assert/strict";
import { IDBObjectStore } from "fake-indexeddb";
import { executionFixture, stamp } from "./localExecutionFixtures.ts";
import { localB, nativeTransaction } from "./localIndexedDBFixtures.ts";
import type { HabitDefinition } from "../../src/shared/habits";

const habit: HabitDefinition = { id: 8, name: "Synthetic Habit", activeDays: ["monday"],
  startDate: "2026-11-01", archived: false, createdAt: stamp, updatedAt: stamp };
const complete = { habitId: 8, date: "2026-11-23", completed: true };
const code = (expected: string) => (error: unknown) =>
  typeof error === "object" && error !== null && "code" in error && error.code === expected;

test("Habit completion and reversal commit exactly one zero-XP event each and survive reopening", async t => {
  const f = executionFixture(t), a = f.make(), scope = f.authority();
  await a.services.habitRepository.replace({ habits: [habit], completions: [] });
  const repo = a.services.habitRepository;
  const before = repo.revision!.authorityOf(await repo.initialize())!;
  assert.equal(await repo.executeLocal!(complete, before, scope), "saved");
  a.close();
  const b = f.make(), reopened = b.services.habitRepository;
  const state = await reopened.initialize();
  assert.equal(state.completions.length, 1);
  const authority = reopened.revision!.authorityOf(state)!;
  assert.equal(await reopened.executeLocal!(complete, authority, scope), "unchanged");
  assert.equal(await reopened.executeLocal!({ ...complete, completed: false }, authority, scope), "saved");
  b.close();
  const c = f.make();
  assert.deepEqual((await c.services.habitRepository.initialize()).completions, []);
  const history = await c.services.executionHistoryRepository.readCurrent();
  assert.deepEqual(history.map(row => row.type), ["habit_uncompleted", "habit_completed"]);
  assert.equal(history.reduce((sum, row) => sum + row.xpAwarded, 0), 0);
});

test("parallel Habit completion and stale snapshot writes preserve the winning completion", async t => {
  const f = executionFixture(t), a = f.make(), b = f.make(), scope = f.authority();
  const ar = a.services.habitRepository, br = b.services.habitRepository;
  await ar.replace({ habits: [habit], completions: [] });
  const oldA = await ar.initialize(), oldB = await br.initialize();
  const results = await Promise.allSettled([
    ar.executeLocal!(complete, ar.revision!.authorityOf(oldA)!, scope),
    br.executeLocal!(complete, br.revision!.authorityOf(oldB)!, scope),
  ]);
  assert.equal(results.filter(result => result.status === "fulfilled" && result.value === "saved").length, 1);
  assert.equal(results.filter(result => result.status === "rejected" && code("revision-conflict")(result.reason)).length, 1);
  await assert.rejects(br.replace(oldB, br.revision!.authorityOf(oldB)), code("revision-conflict"));
  assert.equal((await br.initialize()).completions.length, 1);
  assert.equal((await a.services.executionHistoryRepository.readCurrent()).length, 1);
});

test("Habit abort after a History request succeeds leaves neither side committed", async t => {
  const f = executionFixture(t), a = f.make(), scope = f.authority();
  const repo = a.services.habitRepository;
  await repo.replace({ habits: [habit], completions: [] });
  const before = await repo.initialize();
  const authority = repo.revision!.authorityOf(before)!;
  const add = IDBObjectStore.prototype.add;
  t.mock.method(IDBObjectStore.prototype, "add", function(this: IDBObjectStore, ...args: Parameters<typeof add>) {
    const request = add.apply(this, args);
    if (args[0]?.collection === "execution-history") request.addEventListener("success", () => this.transaction.abort());
    return request;
  });
  await assert.rejects(repo.executeLocal!(complete, authority, scope), code("aborted"));
  const b = f.make(), reopened = b.services.habitRepository;
  const saved = await reopened.initialize();
  assert.deepEqual(saved, before);
  assert.deepEqual(reopened.revision!.authorityOf(saved), authority);
  assert.deepEqual(await b.services.executionHistoryRepository.readCurrent(), []);
});

test("Habit execution requires matching active workspace and v3 upgrade retains earlier revisions", async t => {
  const f = executionFixture(t), a = f.make(), b = f.make(localB), scope = f.authority();
  const owner = scope.key;
  const raw = await f.f.native(undefined, 3, (db, tx) => {
    db.createObjectStore("metadata", { keyPath: "key" });
    const store = db.createObjectStore("records", { keyPath: ["collection", "id"] });
    store.createIndex("by-collection", "collection");
    store.createIndex("by-domain-order", ["collection", "value.order"]);
    tx.objectStore("metadata").add({ key: "workspace", owner, version: 3 });
    for (const domain of ["tasks", "planning", "history"]) store.add({
      collection: "local-revisions", id: domain, value: { version: 1, owner, domain, revision: 11 },
    });
    store.add({ collection: "habit-definitions", id: "8", value: { version: 1, owner, order: 0, record: habit } });
  });
  raw.close();
  const repo = a.services.habitRepository;
  const snapshot = await repo.initialize();
  assert.deepEqual(snapshot.habits, [habit]);
  const authority = repo.revision!.authorityOf(snapshot)!;
  await assert.rejects(repo.replace({ habits: [], completions: [] }), code("revision-conflict"));
  const upgraded = await f.f.native();
  const taskRevision = await nativeTransaction(upgraded, "records", "readonly", (tx, result) => {
    const request = tx.objectStore("records").get(["local-revisions", "tasks"]);
    request.onsuccess = () => result(request.result.value.revision);
  });
  assert.equal(taskRevision, 11);
  const otherScope = f.authority(localB);
  await assert.rejects(b.services.habitRepository.executeLocal!(complete, authority, otherScope), code("authority-mismatch"));
  scope.retire();
  await assert.rejects(repo.executeLocal!(complete, authority, scope), /retired workspace/);
  assert.equal((await repo.initialize()).completions.length, 0);
  assert.deepEqual(await b.services.executionHistoryRepository.readCurrent(), []);
});
