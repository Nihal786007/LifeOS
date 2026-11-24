import test from "node:test";
import assert from "node:assert/strict";
import { executionFixture } from "./localExecutionFixtures.ts";
import { localB } from "./localIndexedDBFixtures.ts";
import { dashboardRepository } from "../../src/personal/widgets/dashboardRepository.ts";
import {
  classifyWidgetImport, countdownState, DASHBOARD_DATASET, DASHBOARD_ID, newWidget, safeWidgetUrl,
  validWidgetDate, validWidgetZone, validWidgets, WIDGET_LIMIT, type WidgetInstance,
} from "../../src/personal/widgets/widgetLayout.ts";
import { exportWorkspaceArchive, parseWorkspaceArchive } from "../../src/data/recovery/workspaceArchive.ts";
import { restoreWorkspaceCandidate } from "../../src/data/recovery/restoreWorkspaceCandidate.ts";
import { protectWorkspaceArchive, unlockWorkspaceArchive } from "../../src/data/recovery/protectedWorkspaceArchive.ts";

function widget<T extends WidgetInstance["type"]>(type: T, config: Extract<WidgetInstance, { type: T }>["config"]) {
  return { ...newWidget(type), config } as Extract<WidgetInstance, { type: T }>;
}

const note = () => widget("note", { text: "LifeOS café <b>Plain text</b>" });
const event = { title: "Synthetic premiere", date: "2026-11-01", time: "", zone: "America/New_York", url: "" };
const photo = {
  // A synthetic 1 x 1 PNG, independent of fixtures and the founder's files.
  mime: "image/png" as const,
  base64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aR9sAAAAASUVORK5CYII=",
};

test("dashboard accepts only registered versions, exact schemas, bounded layouts and stable unique identities", () => {
  const sample = note();
  assert.equal(validWidgets([sample, newWidget("habits")]), true);
  for (const invalid of [[sample, sample], [{ ...sample, version: 2 }], [{ ...sample, size: "unbounded" }],
    [{ ...sample, type: "remote-script" }], [{ ...sample, config: { ...sample.config, html: "<script>" } }],
    Array.from({ length: WIDGET_LIMIT + 1 }, note)]) assert.equal(validWidgets(invalid), false);
});

test("import offers a preview suggestion and rejects unsafe links and invalid or ambiguous dates", () => {
  for (const value of ["javascript:alert(1)", "data:text/html,Example", "file:///C:/fake", "https://user:pass@example.invalid", "https://example.invalid/a\nb"]) {
    assert.equal(safeWidgetUrl(value), undefined);
    assert.equal(classifyWidgetImport(value).type, "note");
  }
  assert.deepEqual(classifyWidgetImport("https://example.invalid/date/2026-12-01"), { type: "bookmark", url: "https://example.invalid/date/2026-12-01" });
  assert.deepEqual(classifyWidgetImport("Release confirmed 2026-12-01"), { type: "countdown", date: "2026-12-01" });
  assert.deepEqual(classifyWidgetImport("December 18, 2026 (18 December 2026)"), { type: "countdown", date: "2026-12-18" });
  assert.equal(classifyWidgetImport("Either 2026-12-01 or 2026-12-03").type, "note");
  assert.equal(validWidgetDate("2026-02-29"), false);
  assert.equal(validWidgetZone("Unsupported/Zone"), false);
  assert.equal(validWidgetZone("Asia/Kolkata"), true);
});

test("countdown date-only follows its confirmed zone and timed countdowns handle DST", () => {
  const at = (value: string) => new Date(value);
  assert.deepEqual(countdownState(event, at("2026-11-01T03:59:59Z")), { days: 1, elapsed: false });
  assert.deepEqual(countdownState(event, at("2026-11-02T04:59:59Z")), { days: 0, elapsed: false });
  assert.deepEqual(countdownState(event, at("2026-11-02T05:00:00Z")), { days: -1, elapsed: true });
  assert.equal(countdownState({ ...event, time: "01:30" }, at("2026-11-01T05:29:00Z")).elapsed, false);
  assert.equal(countdownState({ ...event, time: "01:30" }, at("2026-11-01T06:00:00Z")).elapsed, true);
  assert.equal(countdownState({ ...event, date: "2026-03-08", time: "02:30" }, at("2026-03-08T07:00:00Z")).elapsed, true);
});

test("widget images admit bounded raster data and reject forged and oversized payloads", () => {
  assert.equal(validWidgets([widget("photo", { caption: "Test", image: photo })]), true);
  assert.equal(validWidgets([widget("photo", { caption: "", image: { ...photo, mime: "image/jpeg" } })]), false);
  assert.equal(validWidgets([widget("photo", { caption: "", image: { ...photo, base64: "A".repeat(700_000) } })]), false);
  assert.equal(validWidgets([widget("photo", { caption: "", image: { ...photo, base64: btoa("<svg/>") } })]), false);
});

test("dashboard revisions serialize competing writers and deleting widgets preserves canonical Tasks", async t => {
  const f = executionFixture(t), a = f.make(), other = f.make();
  await f.seed(a);
  const first = dashboardRepository(a.database, f.authority()), second = dashboardRepository(other.database, f.authority());
  const result = await Promise.allSettled([first.save(0, [note(), newWidget("tasks")]), second.save(0, [newWidget("habits")])]);
  assert.equal(result.filter(value => value.status === "fulfilled").length, 1);
  const saved = await first.read();
  const cleared = await first.save(saved.revision, []);
  assert.deepEqual(cleared.widgets, []);
  assert.equal((await a.services.taskRepository.initialize()).length, 2);
  assert.equal((await first.save(cleared.revision, null)).widgets, null);
});

test("dashboard is isolated by owner and rejects a retired workspace", async t => {
  const f = executionFixture(t), a = f.make(), b = f.make(localB);
  const scope = f.authority();
  const first = dashboardRepository(a.database, scope);
  const other = dashboardRepository(b.database, f.authority(localB));
  await first.save(0, [note()]);
  assert.equal((await other.read()).widgets, null);
  await assert.rejects(dashboardRepository(a.database, f.authority(localB)).read());
  scope.retire();
  await assert.rejects(first.save(1, []));
});

test("protected recovery rebinds layout ownership and preserves stable widget IDs and image bytes", async t => {
  const f = executionFixture(t), source = f.make(), scope = f.authority();
  const widgets = [note(), widget("photo", { caption: "Test cover", image: photo }),
    { ...widget("countdown", event), hidden: true, size: "wide" as const }];
  const repo = dashboardRepository(source.database, scope);
  await repo.save(0, widgets);
  const raw = await exportWorkspaceArchive(source.database, scope);
  const sealed = await protectWorkspaceArchive(raw, "Synthetic backup only");
  const clear = await unlockWorkspaceArchive(sealed, "Synthetic backup only");
  assert.equal(clear, raw);
  const candidate = await restoreWorkspaceCandidate(clear, scope, { factory: f.f.factory, channelFactory: null });
  const reopened = f.make(candidate.identity);
  const read = await dashboardRepository(reopened.database, f.authority(candidate.identity)).read();
  assert.notEqual(read.owner, scope.key);
  assert.deepEqual(read.widgets, widgets);
  assert.deepEqual((await repo.read()).widgets, widgets);
});

test("older archives remain readable and unsupported persisted layouts are never overwritten", async t => {
  const f = executionFixture(t), source = f.make(), scope = f.authority();
  const previous = await exportWorkspaceArchive(source.database, scope);
  assert.equal((await parseWorkspaceArchive(previous)).inventory[DASHBOARD_DATASET], undefined);
  const restored = await restoreWorkspaceCandidate(previous, scope, { factory: f.f.factory, channelFactory: null });
  const older = f.make(restored.identity);
  assert.equal((await dashboardRepository(older.database, f.authority(restored.identity)).read()).widgets, null);
  const row = { version: 2, owner: scope.key, revision: 1, widgets: [] };
  await source.database.transaction("readwrite", tx => tx.put(DASHBOARD_DATASET, DASHBOARD_ID, row));
  const repo = dashboardRepository(source.database, scope);
  await assert.rejects(repo.read());
  await assert.rejects(repo.save(1, [note()]));
  await assert.rejects(exportWorkspaceArchive(source.database, scope));
  assert.deepEqual(await source.database.transaction("readonly",
    tx => tx.get(DASHBOARD_DATASET, DASHBOARD_ID, tx.result)), row);
});
