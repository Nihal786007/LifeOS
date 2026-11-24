import test from "node:test";
import assert from "node:assert/strict";
import { IDBObjectStore } from "fake-indexeddb";
import { executionFixture, command, stamp } from "./localExecutionFixtures.ts";
import { createLocalDataServices } from "../../src/data/local/createLocalDataServices.ts";
import { localWorkspaceIdentity } from "../../src/workspace/workspaceIdentity.ts";
import { MAX_ARCHIVE_BYTES, canonicalArchiveJSON, exportWorkspaceArchive, parseWorkspaceArchive } from "../../src/data/recovery/workspaceArchive.ts";
import { restoreWorkspaceCandidate } from "../../src/data/recovery/restoreWorkspaceCandidate.ts";

async function editArchive(text: string, modify: (body: Awaited<ReturnType<typeof parseWorkspaceArchive>>) => void) {
  const archive = await parseWorkspaceArchive(text);
  modify(archive);
  const { digest: oldDigest, ...body } = archive;
  void oldDigest;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonicalArchiveJSON(body)));
  return canonicalArchiveJSON({ ...body, digest: Buffer.from(digest).toString("hex") });
}

test("export restores into an independently reopenable candidate while source records and receipts remain intact", async t => {
  const f = executionFixture(t), a = f.make(), scope = f.authority();
  await f.seed(a, true);
  const services = a.services;
  await services.profileRepository.replace({ name: "Synthetic", occupation: "Test", timezone: "Asia/Kolkata", theme: "dark",
    atlasPersonality: "Friendly", xp: 88, level: 4 });
  await services.captureRepository.insert({ id: 9, text: "<script>test-only literal</script> 🧭", createdAt: stamp });
  await services.habitRepository.replace({ habits: [{ id: 8, name: "Synthetic habit", activeDays: ["monday"],
    startDate: "2026-11-01", archived: false, createdAt: stamp, updatedAt: stamp }],
    completions: [{ id: 10, habitId: 8, date: "2026-11-23", completedAt: stamp }] });
  services.atlasMemoryRepository.save([{ id: "memo", type: "preference", topic: "Test", content: "Unicode α",
    source: "explicit_user_statement", status: "active", createdAt: stamp, updatedAt: stamp }]);
  services.notificationStateRepository.save({ readIds: ["test"], dismissedIds: [],
    preferences: { tasks: false, planning: true, habits: true, xp: true, atlas: false } });
  const terminal = await a.focus.start(5, "b7000000-0000-4000-8000-000000000002", stamp, scope);
  await a.focus.transition(terminal, { kind: "complete", confirmedMs: 1_000 }, "2026-11-23T08:01:00Z", scope);
  const activeId = "b7000000-0000-4000-8000-000000000001";
  const session = await a.focus.start(5, activeId, stamp, scope);
  await a.focus.transition(session, { kind: "pause" }, "2026-11-23T08:01:00Z", scope);
  await services.taskRepository.execution!.execute(command(), scope);
  await a.settle();
  const original = await exportWorkspaceArchive(a.database, scope);
  const candidate = await restoreWorkspaceCandidate(original, scope, { factory: f.f.factory, channelFactory: null });
  assert.notDeepEqual(candidate.identity, a.database.identity);
  const b = f.make(candidate.identity);
  await b.initialize();
  assert.deepEqual(await b.services.taskRepository.readCurrent(), await services.taskRepository.readCurrent());
  assert.deepEqual(await b.services.planningRepository.initialize(), await services.planningRepository.initialize());
  assert.deepEqual(await b.services.habitRepository.initialize(), await services.habitRepository.initialize());
  assert.deepEqual(await b.services.executionHistoryRepository.readCurrent(), await services.executionHistoryRepository.readCurrent());
  assert.deepEqual(await b.services.captureRepository.initialize(), await services.captureRepository.initialize());
  assert.deepEqual(b.services.atlasMemoryRepository.load(), services.atlasMemoryRepository.load());
  assert.deepEqual(b.services.notificationStateRepository.load(), services.notificationStateRepository.load());
  assert.deepEqual(await b.services.profileRepository.initialize(), { ...await services.profileRepository.initialize(), xp: 0, level: 1 });
  const restored = await b.focus.read(f.authority(candidate.identity));
  assert.equal(restored?.session.sessionId, activeId);
  assert.equal(restored?.session.status, "paused");
  assert.equal(restored?.owner, f.authority(candidate.identity).key);
  assert.equal(candidate.inventory["task-execution-receipts"], 0);
  assert.equal(candidate.inventory["focus-finalization-receipts"], 0);
  const candidateScope = f.authority(candidate.identity);
  assert.equal((await b.services.taskRepository.execution!.reconcile(command(), candidateScope)).status, "not-recorded");
  assert.deepEqual(await b.focus.readFinalizations(candidateScope), []);
  assert.deepEqual((await parseWorkspaceArchive(await exportWorkspaceArchive(a.database, scope))).data,
    (await parseWorkspaceArchive(original)).data);
  const old = await services.taskRepository.readCurrent();
  await assert.rejects(b.services.taskRepository.replace(old, services.taskRepository.revision!.authorityOf(old)));
});

test("repeated import generates separate candidates and never alters the active source", async t => {
  const f = executionFixture(t), source = f.make(), scope = f.authority();
  const text = await exportWorkspaceArchive(source.database, scope);
  const options = { factory: f.f.factory, channelFactory: null };
  const first = await restoreWorkspaceCandidate(text, scope, options);
  const second = await restoreWorkspaceCandidate(text, scope, options);
  assert.notDeepEqual(first.identity, second.identity);
  assert.deepEqual(first.inventory, second.inventory);
  assert.equal((await source.services.taskRepository.readCurrent()).length, 0);
});

test("valid checksums cannot authorize missing parents or duplicate identifiers", async t => {
  const f = executionFixture(t), a = f.make(), scope = f.authority();
  await f.seed(a, true);
  const text = await exportWorkspaceArchive(a.database, scope);
  const missing = await editArchive(text, archive => {
    archive.data["weekly-focuses"] = [];
    archive.inventory["weekly-focuses"] = 0;
  });
  const duplicated = await editArchive(text, archive => {
    archive.data.tasks.push(archive.data.tasks[0]);
    archive.inventory.tasks++;
  });
  const dbCount = (await f.f.factory.databases()).length;
  for (const invalid of [missing, duplicated, "{", " ".repeat(MAX_ARCHIVE_BYTES + 1)]) {
    await assert.rejects(restoreWorkspaceCandidate(invalid, scope, { factory: f.f.factory }));
  }
  assert.equal((await f.f.factory.databases()).length, dbCount);
  assert.equal((await a.services.taskRepository.readCurrent()).length, 2);
});

test("retirement during archive validation prevents candidate allocation", async t => {
  const f = executionFixture(t), a = f.make(), scope = f.authority();
  const text = await exportWorkspaceArchive(a.database, scope);
  const before = (await f.f.factory.databases()).length;
  const pending = restoreWorkspaceCandidate(text, scope, { factory: f.f.factory });
  scope.retire();
  await assert.rejects(pending, /retired workspace/);
  await assert.rejects(restoreWorkspaceCandidate(text, { key: scope.key.replace("local:", "cloud:"), assertCurrent() {} }, { factory: f.f.factory }));
  assert.equal((await f.f.factory.databases()).length, before);
});

test("exclusive candidate creation refuses an occupied identity and preserves its rows", async t => {
  const f = executionFixture(t), a = f.make(), scope = f.authority();
  await f.seed(a);
  const occupied = localWorkspaceIdentity("b7000000-0000-4000-8000-000000000010");
  const b = f.make(occupied);
  await b.services.captureRepository.insert({ id: 7, text: "Synthetic occupant", createdAt: stamp });
  const text = await exportWorkspaceArchive(a.database, scope);
  t.mock.method(crypto, "randomUUID", () => "b7000000-0000-4000-8000-000000000010");
  await assert.rejects(restoreWorkspaceCandidate(text, scope, { factory: f.f.factory }));
  assert.deepEqual((await b.services.captureRepository.initialize()).map(row => row.id), [7]);
  assert.equal((await b.services.taskRepository.readCurrent()).length, 0);
});

for (const kind of ["abort", "quota"] as const) {
  test(`candidate ${kind} leaves no partially restored rows and keeps the source untouched`, async t => {
    const f = executionFixture(t), a = f.make(), scope = f.authority();
    await f.seed(a, true);
    const text = await exportWorkspaceArchive(a.database, scope);
    const candidateId = "b7000000-0000-4000-8000-000000000011";
    t.mock.method(crypto, "randomUUID", () => candidateId);
    const add = IDBObjectStore.prototype.add;
    t.mock.method(IDBObjectStore.prototype, "add", function(this: IDBObjectStore, ...args: Parameters<typeof add>) {
      if (args[0]?.collection === "tasks" && kind === "quota") throw new DOMException("Synthetic limit", "QuotaExceededError");
      const request = add.apply(this, args);
      if (args[0]?.collection === "tasks") request.addEventListener("success", () => this.transaction.abort());
      return request;
    });
    await assert.rejects(restoreWorkspaceCandidate(text, scope, { factory: f.f.factory, channelFactory: null }));
    t.mock.restoreAll();
    const candidate = createLocalDataServices(localWorkspaceIdentity(candidateId), { factory: f.f.factory, channelFactory: null });
    t.after(() => candidate.close());
    assert.deepEqual(await candidate.services.taskRepository.readCurrent(), []);
    assert.deepEqual((await candidate.services.planningRepository.initialize()).lifeGoals, []);
    assert.equal((await a.services.taskRepository.readCurrent()).length, 2);
    assert.equal((await a.services.planningRepository.initialize()).lifeGoals.length, 1);
  });
}
