import test from "node:test";
import assert from "node:assert/strict";
import { executionFixture, command, stamp } from "./localExecutionFixtures.ts";
import { localB } from "./localIndexedDBFixtures.ts";
import { ARCHIVE_DATASETS, exportWorkspaceArchive, parseWorkspaceArchive, archiveDownload } from "../../src/data/recovery/workspaceArchive.ts";

test("empty workspace archive inventories every supported dataset and all four revisions", async t => {
  const f = executionFixture(t), source = f.make();
  const text = await exportWorkspaceArchive(source.database, f.authority());
  const archive = await parseWorkspaceArchive(text);
  assert.deepEqual(Object.keys(archive.inventory).sort(), [...ARCHIVE_DATASETS].sort());
  assert.equal(archive.inventory["local-revisions"], 4);
  assert.equal(Object.values(archive.inventory).reduce((total, count) => total + count), 4);
  assert.equal(await archiveDownload(text).text(), text);
});

test("populated archive includes canonical state, Unicode, exact timestamps, links and receipt evidence", async t => {
  const f = executionFixture(t), a = f.make(), scope = f.authority();
  await f.seed(a, true);
  const s = a.services;
  await s.captureRepository.insert({ id: 12, text: "Plan café 🧭 नमस्ते", createdAt: stamp });
  await s.profileRepository.replace({ name: "Fixture", occupation: "Test", timezone: "UTC", theme: "light",
    atlasPersonality: "Friendly", xp: 99, level: 9 });
  await s.habitRepository.replace({ habits: [{ id: 8, name: "Synthetic habit", activeDays: ["monday"],
    startDate: "2026-11-01", archived: false, createdAt: stamp, updatedAt: stamp }],
    completions: [{ id: 21, habitId: 8, date: "2026-11-23", completedAt: stamp }] });
  s.atlasMemoryRepository.save([{ id: "mem", type: "preference", topic: "fixture", content: "May contain private notes",
    source: "explicit_user_statement", status: "active", createdAt: stamp, updatedAt: stamp }]);
  s.notificationStateRepository.save({ readIds: ["notice"], dismissedIds: [],
    preferences: { tasks: false, planning: true, habits: true, xp: true, atlas: false } });
  const id = "a6000000-0000-4000-8000-000000000001";
  const active = await a.focus.start(5, id, stamp, scope);
  await a.focus.transition(active, { kind: "complete", confirmedMs: 1000 }, "2026-11-23T08:01:00.000Z", scope);
  await a.focus.start(5, "a6000000-0000-4000-8000-000000000002", stamp, scope);
  await s.taskRepository.execution!.execute(command(), scope);
  await a.settle();
  const expectedXP = (await s.executionHistoryRepository.readCurrent()).reduce((sum, row) => sum + row.xpAwarded, 0);
  const { data, inventory } = await parseWorkspaceArchive(await exportWorkspaceArchive(a.database, scope));
  assert.equal(inventory.captures, 1);
  assert.deepEqual(data.captures[0].value, { version: 1, order: 0, capture: { id: 12, text: "Plan café 🧭 नमस्ते", createdAt: stamp } });
  assert.equal((data.tasks[0].value as { record: { weeklyTargetId: number } }).record.weeklyTargetId, 3);
  assert.equal(inventory["life-goals"], 1);
  assert.equal(inventory["monthly-outcomes"], 1);
  assert.equal(inventory["weekly-focuses"], 1);
  assert.equal(inventory["atlas-memory"], 1);
  assert.equal(inventory["notification-state"], 1);
  assert.equal(inventory["task-execution-receipts"], 1);
  assert.equal(inventory["habit-completions"], 1);
  assert.equal(inventory["focus-active-sessions"], 1);
  assert.equal(inventory["focus-finalization-receipts"], 1);
  assert.ok(!("xp" in (data.profiles[0].value as { record: object }).record));
  assert.equal(data["execution-history"].reduce((sum, row) => sum + (row.value as { record: { xpAwarded: number } }).record.xpAwarded, 0), expectedXP);
});

test("archive stays consistent across a competing atomic Task completion", async t => {
  const f = executionFixture(t), a = f.make(), b = f.make(), scope = f.authority();
  await f.seed(a, true);
  const [archive] = await Promise.all([exportWorkspaceArchive(a.database, scope),
    b.services.taskRepository.execution!.execute(command(), scope)]);
  const snapshot = await parseWorkspaceArchive(archive);
  const completed = (snapshot.data.tasks[0].value as { record: { completed: boolean } }).record.completed;
  assert.equal(snapshot.inventory["task-execution-receipts"], completed ? 1 : 0);
  assert.equal(snapshot.inventory["execution-history"], completed ? 4 : 0);
});

test("archive rejects foreign scope, excludes other databases and ignores unrelated storage", async t => {
  const f = executionFixture(t), a = f.make(), b = f.make(localB), scope = f.authority();
  await b.services.captureRepository.insert({ id: 7, text: "Only in B", createdAt: stamp });
  await a.database.transaction("readwrite", tx => tx.add("unrelated-session", "fixture", { accessToken: "not exported" }));
  const archive = await exportWorkspaceArchive(a.database, scope);
  assert.equal(archive.includes("Only in B") || archive.includes("accessToken"), false);
  await assert.rejects(exportWorkspaceArchive(a.database, f.authority(localB)));
  scope.retire();
  await assert.rejects(exportWorkspaceArchive(a.database, scope));
});

test("archive rejects credential-shaped fields in canonical extras and storage failure", async t => {
  const f = executionFixture(t), a = f.make();
  const fixture = { id: 7, text: "Synthetic note", createdAt: stamp, extras: { accessToken: "fixture" } };
  await a.services.captureRepository.insert(fixture);
  await assert.rejects(exportWorkspaceArchive(a.database, f.authority()));
  a.close();
  await assert.rejects(exportWorkspaceArchive(a.database, f.authority()));
});

test("archive detects content corruption and rejects unsupported format and schema", async t => {
  const f = executionFixture(t), a = f.make();
  const archive = JSON.parse(await exportWorkspaceArchive(a.database, f.authority()));
  await assert.rejects(parseWorkspaceArchive(JSON.stringify({ ...archive, format: 2 })));
  await assert.rejects(parseWorkspaceArchive(JSON.stringify({ ...archive, schema: 99 })));
  await assert.rejects(parseWorkspaceArchive(JSON.stringify({ ...archive, createdAt: "2026-01-01T00:00:00Z" })));
  await assert.rejects(parseWorkspaceArchive(JSON.stringify({ ...archive, digest: "0".repeat(64) })));
});
