import test from "node:test";
import assert from "node:assert/strict";
import { IDBObjectStore } from "fake-indexeddb";
import { executionFixture, task, goal, month, week, command, stamp } from "./localExecutionFixtures.ts";
import { localA, localB, nativeTransaction } from "./localIndexedDBFixtures.ts";
import { LOCAL_SCHEMA_VERSION } from "../../src/data/local/localWorkspaceDatabase.ts";
import type { SnapshotAuthority } from "../../src/data/revisionAuthority";
import type { Task, UserProfile } from "../../src/shared/types";
import type { PlanningRepositoryState } from "../../src/data/planning/asyncPlanningRepository";
import type { ExecutionRecord } from "../../src/shared/execution";
type Bundle = ReturnType<ReturnType<typeof executionFixture>["make"]>;
const conflict = (error: unknown) => !!error && typeof error === "object" && "code" in error && error.code === "revision-conflict";
const owned = (record: unknown) => ({ version: 1, owner: "local:11111111-1111-4111-8111-111111111111", order: 0, record });
const event = (title: string): ExecutionRecord => ({ id: 90, entityId: 4, title, type: "system", createdAt: stamp, xpAwarded: 0 });
function port(b: Bundle, domain: "tasks" | "planning" | "history") {
  if (domain === "tasks") { const r = b.services.taskRepository; return { read: () => r.readCurrent(), authority: (v: unknown) => r.revision!.authorityOf(v as Task[]), write: (title: string, expected?: SnapshotAuthority) => r.replace([{ ...task(), title }], expected) }; }
  if (domain === "planning") { const r = b.services.planningRepository; return { read: () => r.initialize(), authority: (v: unknown) => r.revision!.authorityOf(v as PlanningRepositoryState), write: (title: string, expected?: SnapshotAuthority) => r.replace({ lifeGoals: [{ ...goal, title }], monthlyOutcomes: [month], weeklyFocuses: [week] }, expected) }; }
  const r = b.services.executionHistoryRepository; return { read: () => r.readCurrent(), authority: (v: unknown) => r.revision!.authorityOf(v as ExecutionRecord[]), write: (title: string, expected?: SnapshotAuthority) => r.replace([event(title)], expected) };
}

for (const domain of ["tasks", "planning", "history"] as const) {
  test(`${domain}: A reads N, B commits N+1, stale A conflicts, explicit current write succeeds`, async t => {
    const f = executionFixture(t); const a = f.make(), b = f.make(); await f.seed(a, true); await b.initialize(); const pa = port(a, domain), pb = port(b, domain);
    const old = await pa.read(), authority = pa.authority(old)!; const freshB = await pb.read();
    await pb.write("Synthetic B winner", pb.authority(freshB)); const winner = await pb.read();
    assert.equal(pb.authority(winner)!.revision, authority.revision + 1);
    await assert.rejects(pa.write("Synthetic A stale", authority), conflict); assert.deepEqual(await pa.read(), winner);
    const current = await pa.read(); await pa.write("Synthetic A reviewed", pa.authority(current));
    const reviewed = await pa.read(); assert.equal(pa.authority(reviewed)!.revision, authority.revision + 2);
    a.close(); b.close(); const reopened = port(f.make(), domain); assert.deepEqual(await reopened.read(), reviewed);
    assert.equal(reopened.authority(await reopened.read())!.revision, authority.revision + 2);
  });
  test(`${domain}: legacy unversioned replacement cannot erase newer atomic Task execution`, async t => {
    const f = executionFixture(t); const a = f.make(), b = f.make(); await f.seed(a, true); const p = port(a, domain);
    const old = await p.read(), authority = p.authority(old)!;
    assert.equal((await b.services.taskRepository.execution!.execute(command(), f.authority())).status, "saved");
    const committed = await p.read(); await assert.rejects(p.write("Legacy stale snapshot"), conflict);
    await assert.rejects(p.write("Explicit stale snapshot", authority), conflict); assert.deepEqual(await p.read(), committed);
    assert.equal((await b.services.executionHistoryRepository.readCurrent()).length, 4);
  });
}

test("background reads and subscription snapshots never upgrade authority of a previously loaded array", async t => {
  const f = executionFixture(t); const a = f.make(), b = f.make(); await f.seed(a); const r = a.services.taskRepository;
  const old = await r.readCurrent(), oldAuthority = r.revision!.authorityOf(old)!;
  let stop: () => void = () => undefined; const changed = new Promise<Task[]>(resolve => { stop = r.subscribe(e => { if (e.type === "tasks" && e.tasks[0]?.completed) resolve(e.tasks); }); });
  t.after(() => stop()); await b.services.taskRepository.execution!.execute(command(), f.authority()); const pushed = await changed;
  assert.equal(r.revision!.authorityOf(pushed)!.revision, oldAuthority.revision + 1); await r.readCurrent();
  assert.equal(r.revision!.authorityOf(old)!.revision, oldAuthority.revision);
  await assert.rejects(r.replace(old, oldAuthority), conflict); assert.equal((await r.readCurrent())[0].completed, true);
});

test("owner/domain mismatch cannot authorize a write even when revision numbers match", async t => {
  const f = executionFixture(t); const a = f.make(), b = f.make(localB); await f.seed(a, true); await f.seed(b, true);
  const ar = a.services.taskRepository, br = b.services.taskRepository, before = await br.readCurrent();
  await assert.rejects(br.replace([task()], ar.revision!.authorityOf(await ar.readCurrent())), (e: unknown) => !!e && typeof e === "object" && "code" in e && e.code === "authority-mismatch");
  await assert.rejects(ar.replace([task()], a.services.planningRepository.revision!.authorityOf(await a.services.planningRepository.initialize())));
  assert.deepEqual(await br.readCurrent(), before);
});

test("native abort after request success rolls back revision and canonical data together", async t => {
  const f = executionFixture(t); const b = f.make(); await f.seed(b); const r = b.services.taskRepository, prior = await r.readCurrent(), auth = r.revision!.authorityOf(prior)!;
  const original = IDBObjectStore.prototype.add;
  t.mock.method(IDBObjectStore.prototype, "add", function(this: IDBObjectStore, ...args: Parameters<typeof original>) {
    const request = original.apply(this, args); if ((args[0] as { collection?: string }).collection === "tasks") request.addEventListener("success", () => this.transaction.abort()); return request;
  }); await assert.rejects(r.replace([{ ...task(), title: "Not committed" }], auth)); t.mock.restoreAll(); b.close();
  const reopened = f.make().services.taskRepository, saved = await reopened.readCurrent(); assert.deepEqual(saved, prior); assert.equal(reopened.revision!.authorityOf(saved)!.revision, auth.revision);
});

test("quota failure while incrementing revision preserves all previously committed records", async t => {
  const f = executionFixture(t); const b = f.make(); await f.seed(b); const r = b.services.taskRepository, prior = await r.readCurrent(), auth = r.revision!.authorityOf(prior)!; const original = IDBObjectStore.prototype.put;
  t.mock.method(IDBObjectStore.prototype, "put", function(this: IDBObjectStore, ...args: Parameters<typeof original>) {
    if ((args[0] as { collection?: string }).collection === "local-revisions") throw new DOMException("Synthetic quota", "QuotaExceededError"); return original.apply(this, args);
  }); await assert.rejects(r.replace([task(7)], auth)); t.mock.restoreAll(); b.close();
  const reopened = f.make().services.taskRepository, saved = await reopened.readCurrent(); assert.deepEqual(saved, prior); assert.equal(reopened.revision!.authorityOf(saved)!.revision, auth.revision);
});

test("atomic Task commit increments all protected domains, duplicate receipt increments none and never duplicates XP", async t => {
  const f = executionFixture(t); const b = f.make(); await f.seed(b, true);
  const domains = ["tasks", "planning", "history"] as const;
  const before = await Promise.all(domains.map(async d => { const p = port(b, d); return p.authority(await p.read())!.revision; }));
  const e = b.services.taskRepository.execution!; await e.execute(command(), f.authority());
  const after = await Promise.all(domains.map(async d => { const p = port(b, d); return p.authority(await p.read())!.revision; }));
  assert.deepEqual(after, before.map(n => n + 1)); const h = await b.services.executionHistoryRepository.readCurrent();
  await e.execute(command(), f.authority()); assert.deepEqual(await b.services.executionHistoryRepository.readCurrent(), h);
  assert.deepEqual(await Promise.all(domains.map(async d => { const p = port(b, d); return p.authority(await p.read())!.revision; })), after);
});

test("competing connections with the same expected revision produce one winner and one typed conflict", async t => {
  const f = executionFixture(t); const a = f.make(), b = f.make(); await f.seed(a); const ra = a.services.taskRepository, rb = b.services.taskRepository;
  const oldA = await ra.readCurrent(), oldB = await rb.readCurrent();
  const outcomes = await Promise.allSettled([ra.replace([{ ...task(), title: "A" }], ra.revision!.authorityOf(oldA)), rb.replace([{ ...task(), title: "B" }], rb.revision!.authorityOf(oldB))]);
  assert.equal(outcomes.filter(x => x.status === "fulfilled").length, 1); assert.ok(outcomes.some(x => x.status === "rejected" && conflict(x.reason)));
  const reopened = f.make().services.taskRepository; assert.equal((await reopened.readCurrent()).length, 1);
});

test("History clear/replace/remove are fenced while independent appends preserve committed awards", async t => {
  const f = executionFixture(t); const b = f.make(); await f.seed(b); const r = b.services.executionHistoryRepository, old = await r.readCurrent(), authority = r.revision!.authorityOf(old)!;
  await b.services.taskRepository.execution!.execute(command(), f.authority()); await r.append([event("Synthetic independent event")]);
  await assert.rejects(r.clear(authority), conflict); await assert.rejects(r.replace(old, authority), conflict);
  const latest = await r.readCurrent(); assert.equal(latest.length, 2); assert.ok(latest.some(row => row.xpAwarded > 0));
  const award = latest.find(row => row.xpAwarded > 0)!;
  await assert.rejects(r.remove(award.id), conflict); await assert.rejects(r.remove(award.id, authority), conflict);
  assert.deepEqual(await r.readCurrent(), latest);
  await r.remove(90, r.revision!.authorityOf(latest));
  assert.deepEqual(await r.readCurrent(), latest.filter(row => row.id !== 90));
});

test("v2-to-current upgrade preserves complete canonical rows across all eight ports", async t => {
  const f = executionFixture(t); const b = f.make(); const owner = "local:11111111-1111-4111-8111-111111111111";
  const profile: UserProfile = { name: "Synthetic", occupation: "Test", timezone: "UTC", theme: "light", atlasPersonality: "Professional", level: 1, xp: 0 };
  const entries = [
    { collection: "captures", id: "50", value: { version: 1, order: 7, capture: { id: 50, text: "Synthetic retained Capture", createdAt: stamp, extras: { preserved: true } } } },
    { collection: "tasks", id: "4", value: owned({ ...task(), weeklyTargetId: 3 }) },
    { collection: "life-goals", id: "1", value: owned(goal) }, { collection: "monthly-outcomes", id: "2", value: owned(month) }, { collection: "weekly-focuses", id: "3", value: owned(week) },
    { collection: "habit-definitions", id: "8", value: owned({ id: 8, name: "Synthetic", activeDays: ["monday"], startDate: "2026-11-23", archived: false, createdAt: stamp, updatedAt: stamp }) },
    { collection: "habit-completions", id: "9", value: owned({ id: 9, habitId: 8, date: "2026-11-23", completedAt: stamp }) },
    { collection: "execution-history", id: "h:0", value: owned(event("Synthetic history")) }, { collection: "profiles", id: "current", value: owned(profile) },
    { collection: "atlas-memory", id: "memory-1", value: owned({ id: "memory-1", type: "preference", topic: "Synthetic", content: "Synthetic context", source: "explicit_user_statement", createdAt: stamp, updatedAt: stamp, status: "active" }) },
    { collection: "notification-state", id: "current", value: owned({ readIds: ["synthetic"], dismissedIds: [], preferences: { tasks: true, habits: true, planning: true, xp: true, atlas: true } }) },
  ];
  const raw = await f.f.native(undefined, 2, (db, tx) => {
    db.createObjectStore("metadata", { keyPath: "key" }); const records = db.createObjectStore("records", { keyPath: ["collection", "id"] }); records.createIndex("by-collection", "collection"); records.createIndex("by-domain-order", ["collection", "value.order"]);
    tx.objectStore("metadata").add({ key: "workspace", owner, version: 2 }); for (const row of entries) records.add(row);
  }); raw.close(); await b.initialize(); assert.equal(LOCAL_SCHEMA_VERSION, 4);
  const upgraded = await f.f.native(); const rows = await nativeTransaction<typeof entries>(upgraded, "records", "readonly", (tx, done) => { const req = tx.objectStore("records").getAll(); req.onsuccess = () => done(req.result); });
  for (const original of entries) assert.deepEqual(rows.find(row => row.collection === original.collection && row.id === original.id), original);
  assert.equal(rows.filter(row => row.collection === "local-revisions").length, 4);
  // Migrated data is never an untouched bootstrap domain. A legacy caller must
  // not gain authority to replace pre-upgrade records by omitting its revision.
  await assert.rejects(b.services.taskRepository.replace([]), conflict);
  await assert.rejects(b.services.planningRepository.replace({ lifeGoals: [], monthlyOutcomes: [], weeklyFocuses: [] }), conflict);
  await assert.rejects(b.services.executionHistoryRepository.replace([]), conflict);
  assert.equal((await b.services.taskRepository.readCurrent()).length, 1); assert.equal((await b.services.habitRepository.initialize()).completions.length, 1);
  assert.deepEqual(await b.services.profileRepository.initialize(), profile); assert.equal(b.services.atlasMemoryRepository.load().length, 1);
  assert.deepEqual(b.services.notificationStateRepository.load().readIds, ["synthetic"]); assert.equal((await b.services.captureRepository.initialize())[0].id, 50);
});

for (const kind of ["owner", "index", "reserved revision collision"] as const) test(`rejected v2 upgrade (${kind}) preserves the old schema and rows`, async t => {
  const f = executionFixture(t); const b = f.make(); const capture = { collection: "captures", id: "50", value: { retained: true } };
  const raw = await f.f.native(undefined, 2, (db, tx) => {
    db.createObjectStore("metadata", { keyPath: "key" }); const records = db.createObjectStore("records", { keyPath: ["collection", "id"] }); records.createIndex("by-collection", "collection"); records.createIndex("by-domain-order", kind === "index" ? "wrongPath" : ["collection", "value.order"]);
    tx.objectStore("metadata").add({ key: "workspace", owner: kind === "owner" ? "local:foreign" : "local:11111111-1111-4111-8111-111111111111", version: 2 }); records.add(capture);
    if (kind === "reserved revision collision") records.add({ collection: "local-revisions", id: "tasks", value: { retained: true } });
  }); raw.close(); await assert.rejects(b.initialize()); const old = await f.f.native(undefined, 2); assert.equal(old.version, 2);
  const row = await nativeTransaction(old, "records", "readonly", (tx, done) => { const req = tx.objectStore("records").get(["captures", "50"]); req.onsuccess = () => done(req.result); }); assert.deepEqual(row, capture);
});

test("revision fences need no network or authenticated backend", async t => {
  let calls = 0; t.mock.method(globalThis, "fetch", async () => { calls++; throw new Error("Network forbidden"); });
  const f = executionFixture(t); const b = f.make(); await f.seed(b); await b.services.taskRepository.execution!.execute(command(), f.authority()); assert.equal(calls, 0);
  assert.equal(b.database.identity.kind, "local"); assert.equal(localA.kind, "local");
});
