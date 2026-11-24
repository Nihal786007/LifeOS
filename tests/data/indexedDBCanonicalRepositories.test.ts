import test from "node:test";
import assert from "node:assert/strict";
import { IDBObjectStore } from "fake-indexeddb";
import { indexedFixture, localA, localB, nativeTransaction } from "./localIndexedDBFixtures.ts";
import { createLocalDataServices } from "../../src/data/local/createLocalDataServices.ts";
import { LocalStorageError } from "../../src/data/local/localStorageError.ts";
import type { Task, LifeGoal, MonthlyTarget, WeeklyTarget, UserProfile } from "../../src/shared/types.ts";
import type { HabitDefinition } from "../../src/shared/habits.ts";
import type { ExecutionRecord } from "../../src/shared/execution.ts";
import type { AtlasMemoryItem } from "../../src/atlas/memory/types.ts";
import type { PlanningRepositoryState } from "../../src/data/planning/asyncPlanningRepository.ts";

const stamp = "2026-11-23T08:00:00.000Z";
const task = (id = 4): Task => ({ id, title: `Synthetic ${id}`, priority: "medium", completed: false, createdAt: stamp });
const goal: LifeGoal = { id: 1, title: "Synthetic goal", progress: 0, completed: false, startDate: "2026-11-23", createdAt: stamp };
const month: MonthlyTarget = { id: 2, title: "Synthetic month", month: 11, year: 2026, goalId: 1, progress: 0, completed: false, createdAt: stamp };
const week: WeeklyTarget = { id: 3, title: "Synthetic week", week: 4, monthlyTargetId: 2, weekStartDate: "2026-11-23", weekEndDate: "2026-11-29", progress: 0, completed: false, createdAt: stamp };
const planning = () => ({ lifeGoals: [goal], monthlyOutcomes: [month], weeklyFocuses: [week] });
const habit: HabitDefinition = { id: 8, name: "Synthetic habit", activeDays: ["monday"], startDate: "2026-11-23", archived: false, createdAt: stamp, updatedAt: stamp };
const history = (id = 9): ExecutionRecord => ({ id, entityId: 4, type: "task_completed", title: "Synthetic completion", xpAwarded: 10, createdAt: stamp, metadata: { focusSessionId: "synthetic-focus", durationSeconds: 60 } });
const profile: UserProfile = { name: "Synthetic", occupation: "Test", timezone: "UTC", theme: "dark", atlasPersonality: "Professional", level: 1, xp: 999 };
const memory: AtlasMemoryItem = { id: "synthetic-memory", type: "preference", topic: "Study", content: "Synthetic preference", source: "explicit_user_statement", createdAt: stamp, updatedAt: stamp, status: "active" };
const code = (expected: string) => (error: unknown) => error instanceof LocalStorageError && error.code === expected;
function setup(t: Parameters<typeof indexedFixture>[0], identity = localA) {
  const f = indexedFixture(t);
  const make = (owner = identity) => { const bundle = createLocalDataServices(owner, { factory: f.factory, channelFactory: null }); t.after(() => bundle.close()); return bundle; };
  return { f, make, bundle: make() };
}

test("all eight canonical ports initialize empty without a cloud session", async t => {
  const { bundle: b } = setup(t); await b.initialize(); const s = b.services;
  assert.equal(Object.keys(s).length, 8); assert.deepEqual(await s.taskRepository.readCurrent(), []);
  assert.deepEqual(await s.planningRepository.initialize(), { lifeGoals: [], monthlyOutcomes: [], weeklyFocuses: [] });
  assert.deepEqual(await s.habitRepository.initialize(), { habits: [], completions: [] });
  assert.deepEqual(await s.executionHistoryRepository.readCurrent(), []); assert.equal(await s.profileRepository.initialize(), null);
  assert.deepEqual(s.atlasMemoryRepository.load(), []); assert.deepEqual(await s.captureRepository.initialize(), []);
  assert.deepEqual(s.notificationStateRepository.load().readIds, []);
});

test("planning/task relationships, completion, exact IDs, order and timestamps survive reopen", async t => {
  const { bundle: b, make } = setup(t); const s = b.services;
  await s.planningRepository.replace(planning());
  const rows = [{ ...task(5), weeklyTargetId: 3, completed: true, completedAt: stamp }, task(4)];
  await s.taskRepository.replace(rows); rows[0].title = "caller changed"; b.close();
  const reopened = make(); assert.deepEqual(await reopened.services.planningRepository.initialize(), planning());
  assert.deepEqual((await reopened.services.taskRepository.initialize()).map(x => x.id), [5, 4]);
  assert.equal((await reopened.services.taskRepository.readCurrent())[0].title, "Synthetic 5");
  assert.equal((await reopened.services.taskRepository.readCurrent())[0].completedAt, stamp);
});

test("planning updates and explicit deletion preserve supported standalone semantics", async t => {
  const { bundle: b } = setup(t); const s = b.services; await s.planningRepository.replace(planning());
  await s.taskRepository.replace([{ ...task(), weeklyTargetId: 3 }]);
  await s.taskRepository.replace([task()], s.taskRepository.revision!.authorityOf(await s.taskRepository.readCurrent())); // Explicit current snapshot detaches children.
  await s.planningRepository.replace({ lifeGoals: [goal], monthlyOutcomes: [], weeklyFocuses: [] }, s.planningRepository.revision!.authorityOf(await s.planningRepository.initialize()));
  assert.deepEqual(await s.taskRepository.readCurrent(), [task()]);
  await s.planningRepository.replace({ lifeGoals: [], monthlyOutcomes: [{ ...month, goalId: undefined }], weeklyFocuses: [{ ...week, monthlyTargetId: undefined }] }, s.planningRepository.revision!.authorityOf(await s.planningRepository.initialize()));
  assert.equal((await s.planningRepository.initialize()).monthlyOutcomes.length, 1);
});

for (const [name, state] of [
  ["missing goal", { ...planning(), lifeGoals: [] }], ["missing month", { ...planning(), monthlyOutcomes: [] }],
  ["duplicate goal", { ...planning(), lifeGoals: [goal, goal] }], ["invalid month", { ...planning(), monthlyOutcomes: [{ ...month, month: -1 }] }],
] as [string, PlanningRepositoryState][]) test(`planning rejects ${name} without overwriting durable state`, async t => {
  const { bundle: b } = setup(t); await b.services.planningRepository.replace(planning());
  await assert.rejects(async () => b.services.planningRepository.replace(structuredClone(state)), code("invalid-record"));
  assert.deepEqual(await b.services.planningRepository.initialize(), planning());
});

test("tasks reject missing weekly parents, duplicate keys and malformed rows", async t => {
  const { bundle: b } = setup(t); const s = b.services; await s.taskRepository.replace([task()]);
  const savedAuthority = s.taskRepository.revision!.authorityOf(await s.taskRepository.readCurrent());
  for (const rows of [[{ ...task(), weeklyTargetId: 3 }], [task(), task()], [{ ...task(), completed: "yes" }]]) {
    await assert.rejects(async () => s.taskRepository.replace(rows as Task[]), code("invalid-record"));
  }
  // A failed queued write remains visible to the barrier until an explicit successful retry.
  await assert.rejects(s.taskRepository.waitForPersistence(), code("invalid-record"));
  await s.taskRepository.replace([task()], savedAuthority); assert.deepEqual(await s.taskRepository.readCurrent(), [task()]);
});

test("workspace B cannot resolve A parents and same canonical IDs remain isolated", async t => {
  const { bundle: a, make } = setup(t); const b = make(localB); await a.services.planningRepository.replace(planning());
  await a.services.taskRepository.replace([{ ...task(), weeklyTargetId: 3 }]);
  await assert.rejects(async () => b.services.taskRepository.replace([{ ...task(), weeklyTargetId: 3 }]), code("invalid-record"));
  await b.services.taskRepository.replace([{ ...task(), title: "B only" }]);
  assert.equal((await a.services.taskRepository.readCurrent())[0].title, "Synthetic 4");
  assert.equal((await b.services.taskRepository.readCurrent())[0].title, "B only");
});

test("habit definitions/completions update atomically and survive reopen", async t => {
  const { bundle: b, make } = setup(t); const state = { habits: [habit], completions: [{ id: 10, habitId: 8, date: "2026-11-23", completedAt: stamp }] };
  await b.services.habitRepository.replace(state); b.close(); const reopened = make();
  const saved = await reopened.services.habitRepository.initialize();
  assert.deepEqual(saved, state);
  await reopened.services.habitRepository.replace({ habits: [{ ...habit, archived: true, archivedAt: stamp }], completions: [] },
    reopened.services.habitRepository.revision!.authorityOf(saved));
  assert.equal((await reopened.services.habitRepository.initialize()).habits[0].archived, true);
});

test("habit missing-parent, duplicate and invalid schedule writes fail before mutation", async t => {
  const { bundle: b } = setup(t); const s = b.services; await s.habitRepository.replace({ habits: [habit], completions: [] });
  for (const state of [{ habits: [], completions: [{ id: 1, habitId: 8, date: "2026-11-23", completedAt: stamp }] }, { habits: [habit, habit], completions: [] }, { habits: [{ ...habit, activeDays: [] }], completions: [] }]) {
    await assert.rejects(async () => s.habitRepository.replace(state), code("invalid-record"));
  }
  assert.deepEqual((await s.habitRepository.initialize()).habits, [habit]);
});

test("History preserves duplicate canonical IDs, prepend order, Focus metadata and exact-ID removal semantics", async t => {
  const { bundle: b, make } = setup(t); const h = b.services.executionHistoryRepository;
  await h.replace([history(1)]); await h.append([history(2), { ...history(2), type: "task_uncompleted", xpAwarded: -10 }]);
  assert.deepEqual((await h.readCurrent()).map(x => x.id), [2, 2, 1]); b.close();
  const reopened = make().services.executionHistoryRepository;
  assert.equal((await reopened.initialize())[0].metadata?.focusSessionId, "synthetic-focus");
  assert.deepEqual((await reopened.remove(2, reopened.revision!.authorityOf(await reopened.readCurrent()))).map(x => x.id), [1]); await reopened.clear(reopened.revision!.authorityOf(await reopened.readCurrent())); assert.deepEqual(await reopened.readCurrent(), []);
});

test("History append is serialized between independent clients without lost occurrences", async t => {
  const { bundle: a, make } = setup(t); const b = make();
  await Promise.all([a.services.executionHistoryRepository.append([history(1)]), b.services.executionHistoryRepository.append([history(2)])]);
  assert.deepEqual((await a.services.executionHistoryRepository.readCurrent()).map(x => x.id).sort(), [1, 2]);
});

test("History rejects malformed events and preserves existing XP-bearing records", async t => {
  const { bundle: b } = setup(t); const h = b.services.executionHistoryRepository; await h.append([history()]);
  await assert.rejects(async () => h.append([{ ...history(), xpAwarded: NaN }]), code("invalid-record"));
  assert.deepEqual(await h.readCurrent(), [history()]);
});

test("profile persists a detached singleton and does not become a new XP ledger", async t => {
  const { bundle: b, make } = setup(t); assert.deepEqual(await b.services.profileRepository.replace(profile), profile);
  b.close(); const r = make(); assert.deepEqual(await r.services.profileRepository.initialize(), profile);
  assert.deepEqual(await r.services.executionHistoryRepository.initialize(), []);
  await assert.rejects(async () => r.services.profileRepository.replace({ ...profile, theme: "invalid" } as unknown as UserProfile), code("invalid-record"));
});

test("Memory and notification synchronous ports expose persistence state and explicit flush", async t => {
  const { bundle: b, make } = setup(t); await b.initialize();
  b.services.atlasMemoryRepository.save([memory]); const notifications = b.services.notificationStateRepository.load();
  notifications.readIds = ["synthetic-notification"]; notifications.preferences.atlas = false; b.services.notificationStateRepository.save(notifications);
  await b.settle(); b.close(); const r = make(); await r.initialize();
  assert.deepEqual(r.services.atlasMemoryRepository.load(), [memory]); assert.deepEqual(r.services.notificationStateRepository.load(), notifications);
  assert.equal(r.services.atlasMemoryRepository.getPersistenceState().phase, "hydrated");
  r.services.atlasMemoryRepository.clear(); r.services.notificationStateRepository.clear(); await r.settle();
  assert.deepEqual(r.services.atlasMemoryRepository.load(), []); assert.deepEqual(r.services.notificationStateRepository.load().readIds, []);
});

test("Memory canonical validator rejects duplicate IDs, incompatible fields and unconfirmed sources", async t => {
  const { bundle: b } = setup(t); await b.initialize();
  assert.throws(() => b.services.atlasMemoryRepository.save([memory, memory]), code("invalid-record"));
  assert.throws(() => b.services.atlasMemoryRepository.save([{ ...memory, source: "inferred" } as unknown as AtlasMemoryItem]), code("invalid-record"));
  assert.deepEqual(b.services.atlasMemoryRepository.load(), []);
});

for (const name of ["tasks", "life-goals", "habit-definitions", "execution-history", "profiles", "atlas-memory", "notification-state"] as const) {
  test(`${name} rejects foreign owned envelopes without rewriting them`, async t => {
    const { bundle: b } = setup(t);
    await b.database.transaction("readwrite", tx => tx.add(name, "current", { version: 1, owner: "local:foreign", order: 0, record: profile }));
    const reads = {
      tasks: () => b.services.taskRepository.initialize(), "life-goals": () => b.services.planningRepository.initialize(),
      "habit-definitions": () => b.services.habitRepository.initialize(), "execution-history": () => b.services.executionHistoryRepository.initialize(),
      profiles: () => b.services.profileRepository.initialize(), "atlas-memory": () => b.services.atlasMemoryRepository.initialize(),
      "notification-state": () => b.services.notificationStateRepository.initialize(),
    };
    await assert.rejects(reads[name](), code("invalid-record"));
    const retained = await b.database.transaction<unknown>("readonly", tx => tx.get(name, "current", value => tx.result(value)));
    assert.equal((retained as { owner: string }).owner, "local:foreign");
  });
}

test("a successful native request followed by abort is never acknowledged as durable", async t => {
  const { bundle: b } = setup(t); await b.initialize(); const original = IDBObjectStore.prototype.add;
  t.mock.method(IDBObjectStore.prototype, "add", function(this: IDBObjectStore, ...args: Parameters<typeof original>) {
    const request = original.apply(this, args); if (this.name === "records") request.addEventListener("success", () => this.transaction.abort()); return request;
  });
  await assert.rejects(b.services.taskRepository.replace([task()]), code("aborted"));
  await assert.rejects(b.services.taskRepository.waitForPersistence(), code("aborted"));
  t.mock.restoreAll(); await b.services.taskRepository.replace([]); assert.deepEqual(await b.services.taskRepository.readCurrent(), []);
});

test("quota failure rolls back a multi-collection Planning replacement", async t => {
  const { bundle: b } = setup(t); await b.services.planningRepository.replace(planning()); const original = IDBObjectStore.prototype.add;
  t.mock.method(IDBObjectStore.prototype, "add", function(this: IDBObjectStore, ...args: Parameters<typeof original>) {
    if (this.name === "records" && (args[0] as { collection?: string }).collection === "monthly-outcomes") throw new DOMException("Synthetic private detail", "QuotaExceededError");
    return original.apply(this, args);
  });
  await assert.rejects(b.services.planningRepository.replace({ ...planning(), lifeGoals: [{ ...goal, title: "not saved" }] }, b.services.planningRepository.revision!.authorityOf(await b.services.planningRepository.initialize())), code("quota-exceeded"));
  t.mock.restoreAll();
  // Inspect storage independently because a failed port barrier deliberately stays failed.
  const rows = await b.database.transaction<{ record: LifeGoal }[]>("readonly", tx => tx.list("life-goals", rows => tx.result(rows.map(r => r.value as { record: LifeGoal }))));
  assert.equal(rows[0].record.title, goal.title);
});

test("void-returning Memory saves cannot silently turn quota failure into persistence confirmation", async t => {
  const { bundle: b } = setup(t); await b.initialize(); const original = IDBObjectStore.prototype.add;
  t.mock.method(IDBObjectStore.prototype, "add", function(this: IDBObjectStore, ...args: Parameters<typeof original>) {
    if (this.name === "records") throw new DOMException("Synthetic", "QuotaExceededError"); return original.apply(this, args);
  });
  b.services.atlasMemoryRepository.save([memory]); await assert.rejects(b.settle(), code("quota-exceeded"));
  assert.equal(b.services.atlasMemoryRepository.getPersistenceState().phase, "error");
  t.mock.restoreAll(); b.services.atlasMemoryRepository.save([]); await b.settle();
});

test("dispose stops subscriptions, rejects queued work and preserves already committed rows", async t => {
  const { bundle: b, make } = setup(t); await b.services.taskRepository.replace([task()]);
  let events = 0; const stop = b.services.taskRepository.subscribe(() => events++); stop();
  const before = events; const queued = b.services.taskRepository.replace([task(5)]); b.close(); await assert.rejects(queued, code("closed"));
  const reopened = make(); assert.deepEqual(await reopened.services.taskRepository.initialize(), [task()]); assert.equal(events, before);
});

test("Goal 2A Capture rows survive the actual v1-to-v2 upgrade unchanged", async t => {
  const { f, bundle: b } = setup(t); const capture = { id: 50, text: "Synthetic retained", createdAt: stamp, extra: { nested: [1] } };
  const value = { version: 1, order: 3, capture };
  const raw = await f.native(undefined, 1, (db, tx) => {
    db.createObjectStore("metadata", { keyPath: "key" }); db.createObjectStore("records", { keyPath: ["collection", "id"] }).createIndex("by-collection", "collection");
    tx.objectStore("metadata").add({ key: "workspace", version: 1, owner: "local:11111111-1111-4111-8111-111111111111" });
    tx.objectStore("records").add({ collection: "captures", id: "50", value });
  }); raw.close(); await b.initialize(); assert.deepEqual(await b.services.captureRepository.initialize(), [capture]);
  assert.deepEqual(await b.database.transaction("readonly", tx => tx.get("captures", "50", row => tx.result(row))), value);
});

test("rejected owner upgrade rolls back the new index and preserves every v1 row", async t => {
  const { f, bundle: b } = setup(t);
  const raw = await f.native(undefined, 1, (db, tx) => {
    db.createObjectStore("metadata", { keyPath: "key" }); db.createObjectStore("records", { keyPath: ["collection", "id"] }).createIndex("by-collection", "collection");
    tx.objectStore("metadata").add({ key: "workspace", version: 1, owner: "local:foreign" }); tx.objectStore("records").add({ collection: "captures", id: "50", value: { retained: true } });
  }); raw.close(); await assert.rejects(b.initialize(), code("schema-mismatch")); const retained = await f.native(undefined, 1);
  assert.equal(retained.transaction("records").objectStore("records").indexNames.contains("by-domain-order"), false);
  const row = await nativeTransaction<{ value: { retained: boolean } }>(retained, "records", "readonly", (tx, result) => { const req = tx.objectStore("records").get(["captures", "50"]); req.onsuccess = () => result(req.result); });
  assert.equal(row.value.retained, true);
});

test("factory rejects authenticated identity tags and performs no network operations", async t => {
  const { f } = setup(t); let calls = 0; t.mock.method(globalThis, "fetch", async () => { calls++; throw new Error("Network forbidden"); });
  assert.throws(() => createLocalDataServices({ kind: "cloud", userId: localA.kind === "local" ? localA.workspaceId : "" } as never, { factory: f.factory }), code("invalid-record"));
  const b = createLocalDataServices(localB, { factory: f.factory, channelFactory: null }); t.after(() => b.close());
  await b.initialize(); await b.services.taskRepository.replace([task()]); await b.settle(); assert.equal(calls, 0);
});
