import assert from "node:assert/strict";
import test from "node:test";
import { localWorkspaceIdentity, cloudWorkspaceIdentity, workspaceKey } from "../../src/workspace/workspaceIdentity.ts";
import { ExecutionHistoryService } from "../../src/services/ExecutionHistoryService.ts";
import { deferred, mountWorkspace, syntheticServices } from "./workspaceHarness.ts";

const a = localWorkspaceIdentity("00000000-0000-4000-8000-000000000001");
const b = localWorkspaceIdentity("00000000-0000-4000-8000-000000000002");

test("actual canonical providers mount locally with no auth, network, storage or automatic writes", async () => {
  const h = await mountWorkspace(); const data = syntheticServices("A");
  try {
    await h.render(a, data.services);
    assert.equal(h.value().scope.identity.kind, "local");
    assert.equal(h.value().tasks[0].title, "A task");
    assert.deepEqual(h.value().goals, ["A goal"]);
    assert.equal(h.value().app.captures[0].text, "A capture");
    assert.equal(h.value().xp, 0);
    assert.equal(data.writes(), 0); assert.equal(h.networkCalls(), 0); assert.deepEqual(h.errors, []);
  } finally { await h.close(); }
});

test("synthetic Task creation/completion uses real canonical engines and existing XP pipeline", async () => {
  const h = await mountWorkspace(); const data = syntheticServices("A");
  try {
    await h.render(a, data.services);
    await h.flush(() => { assert.equal(h.value().planning.createTask({ title: "Synthetic new task" }).status, "accepted"); });
    assert.equal(h.value().tasks.length, 2);
    await h.flush(() => h.value().planning.completeTask(1));
    assert.equal(h.value().tasks.find(task => task.id === 1)?.completed, true);
    assert.ok(ExecutionHistoryService.getAll().some(row => row.type === "task_completed" && row.entityId === 1));
    assert.equal(h.value().xp, ExecutionHistoryService.getTotalXP());
    assert.ok(h.value().xp > 0); assert.equal(h.networkCalls(), 0);
  } finally { await h.close(); }
});

test("A to B exposes only B Tasks, Goals, Captures, History and XP on every protected render", async () => {
  const h = await mountWorkspace(); const first = syntheticServices("A", 11); const second = syntheticServices("B", 22);
  try {
    await h.render(a, first.services); await h.render(b, second.services);
    assert.equal(h.value().tasks[0].title, "B task"); assert.equal(h.value().xp, 22);
    assert.deepEqual(h.value().goals, ["B goal"]); assert.equal(h.value().app.captures[0].text, "B capture");
    assert.equal(ExecutionHistoryService.getAll()[0].title, "B history");
    assert.ok(h.renders.filter(row => row.key === workspaceKey(b)).every(row => row.titles.every(title => title.startsWith("B")) && row.xp === 22));
    assert.equal(first.writes() + second.writes(), 0);
  } finally { await h.close(); }
});

test("A to B to A creates a fresh lifetime; first A callbacks never regain authority", async () => {
  const h = await mountWorkspace(); const first = syntheticServices("A"); const second = syntheticServices("B");
  try {
    await h.render(a, first.services); const original = h.value();
    await h.render(b, second.services); await h.render(a, first.services);
    assert.notEqual(original.scope, h.value().scope); assert.equal(original.scope.isCurrent(), false);
    assert.throws(() => original.planning.completeTask(1), /Workspace lifetime/);
    assert.equal(h.value().tasks[0].title, "A task"); assert.equal(first.writes() + second.writes(), 0);
  } finally { await h.close(); }
});

test("ordinary rerenders and equivalent identity objects retain committed ownership", async () => {
  const h = await mountWorkspace(); const data = syntheticServices("A");
  try {
    await h.render(a, data.services); const scope = h.value().scope;
    for (let index = 0; index < 3; index++) await h.render(localWorkspaceIdentity(a.kind === "local" ? a.workspaceId : ""), data.services);
    assert.equal(h.value().scope, scope); assert.equal(scope.isCurrent(), true); assert.equal(data.writes(), 0);
  } finally { await h.close(); }
});

test("same-owner repository replacement immediately re-gates History before rehydrating", async () => {
  const h = await mountWorkspace(); const first = syntheticServices("Old", 11); const second = syntheticServices("New", 22);
  second.gates.history = deferred();
  try {
    await h.render(a, first.services); const old = h.value();
    await h.render(a, second.services);
    assert.doesNotMatch(h.text(), /Old task|New task|Old goal/); assert.match(h.text(), /Loading your activity history/);
    assert.equal(old.scope.isCurrent(), false);
    await h.flush(() => second.gates.history!.resolve());
    assert.equal(h.value().tasks[0].title, "New task"); assert.equal(h.value().xp, 22);
    assert.equal(first.history.subscriptions(), 0);
  } finally { await h.close(); }
});

test("late A History hydration cannot overwrite B or leak A XP", async () => {
  const h = await mountWorkspace(); const first = syntheticServices("A", 11); const second = syntheticServices("B", 22);
  first.gates.history = deferred();
  try {
    await h.render(a, first.services); assert.equal(h.renders.length, 0);
    await h.render(b, second.services); await h.flush(() => first.gates.history!.resolve());
    assert.equal(h.value().xp, 22); assert.equal(ExecutionHistoryService.getAll()[0].title, "B history");
    assert.equal(first.history.subscriptions(), 0); assert.equal(second.history.subscriptions(), 1);
    assert.deepEqual(h.errors, []);
  } finally { await h.close(); }
});

test("late A Task hydration cannot overwrite B canonical state", async () => {
  const h = await mountWorkspace(); const first = syntheticServices("A"); const second = syntheticServices("B");
  first.gates.tasks = deferred();
  try {
    await h.render(a, first.services); await h.render(b, second.services);
    await h.flush(() => first.gates.tasks!.resolve());
    assert.equal(h.value().tasks[0].title, "B task"); assert.equal(first.tasks.subscriptions(), 0);
    assert.doesNotMatch(h.text(), /A task/);
  } finally { await h.close(); }
});

test("queued retired Task and History watch callbacks are ignored", async () => {
  const h = await mountWorkspace(); const first = syntheticServices("A", 11); const second = syntheticServices("B", 22);
  try {
    await h.render(a, first.services); await h.render(b, second.services);
    await h.flush(() => { first.tasks.emitRetired(first.tasks.read()); first.history.emitRetired(first.history.read()); });
    assert.equal(h.value().tasks[0].title, "B task"); assert.equal(h.value().xp, 22);
    assert.equal(first.tasks.subscriptions(), 0); assert.equal(first.history.subscriptions(), 0);
  } finally { await h.close(); }
});

test("retained Planning, Habit and Capture mutations are rejected before dispatch into B", async () => {
  const h = await mountWorkspace(); const first = syntheticServices("A"); const second = syntheticServices("B");
  try {
    await h.render(a, first.services); const old = h.value(); await h.render(b, second.services);
    assert.throws(() => old.planning.createTask({ title: "Stale" }), /Workspace lifetime/);
    assert.throws(() => old.planning.deleteTask(1), /Workspace lifetime/);
    assert.throws(() => old.habits.completeHabit(1, "2026-01-01"), /Workspace lifetime/);
    await assert.rejects(old.app.addCapture("Stale"), /Workspace lifetime/);
    assert.equal(first.writes() + second.writes(), 0); assert.equal(h.value().xp, 0);
  } finally { await h.close(); }
});

test("Capture creation/deletion waiting for initialization stop before dispatch after a workspace switch", async () => {
  const h = await mountWorkspace(); const first = syntheticServices("A"); const second = syntheticServices("B");
  try {
    await h.render(a, first.services);
    first.gates.captures = deferred();
    const create = h.value().app.addCapture("Synthetic pending").then(() => false, () => true);
    const remove = h.value().app.deleteCapture(20).then(() => false, () => true);
    await h.render(b, second.services); await h.flush(() => first.gates.captures!.resolve());
    assert.equal(await create, true); assert.equal(await remove, true);
    assert.equal(first.writes() + second.writes(), 0);
    assert.equal(first.captures.read().length, 1); assert.equal(h.value().app.captures[0].text, "B capture");
  } finally { await h.close(); }
});

test("late audit completion cannot confirm against B or a later A repository generation", async () => {
  const h = await mountWorkspace(); const first = syntheticServices("A"); const second = syntheticServices("B");
  first.gates.append = deferred();
  try {
    await h.render(a, first.services);
    const pending = ExecutionHistoryService.appendConfirmedForRepository(first.services.executionHistoryRepository,
      [{ id: 99, type: "system", entityId: 1, title: "Synthetic delayed audit", createdAt: "2026-01-01T00:00:00.000Z", xpAwarded: 0 }])
      .then(() => "confirmed", () => "superseded");
    await h.render(b, second.services); await h.render(a, first.services);
    await h.flush(() => first.gates.append!.resolve());
    assert.equal(await pending, "superseded"); assert.equal(second.history.read().length, 0);
    assert.equal(h.value().xp, 0);
  } finally { await h.close(); }
});

test("unmount retires callbacks and releases the History repository", async () => {
  const h = await mountWorkspace(); const data = syntheticServices("A");
  try {
    await h.render(a, data.services); const old = h.value(); await h.unmount();
    assert.equal(old.scope.isCurrent(), false); assert.throws(() => old.planning.completeTask(1), /Workspace lifetime/);
    assert.equal(ExecutionHistoryService.getPersistenceState().phase, "uninitialized");
    assert.equal(data.tasks.subscriptions() + data.history.subscriptions(), 0); assert.equal(data.writes(), 0);
  } finally { await h.close(); }
});

test("unmount during History hydration rejects the retired completion without logging private data", async () => {
  const h = await mountWorkspace(); const data = syntheticServices("A", 11); data.gates.history = deferred();
  try {
    await h.render(a, data.services); await h.unmount(); await h.flush(() => data.gates.history!.resolve());
    assert.equal(ExecutionHistoryService.getPersistenceState().phase, "uninitialized");
    assert.equal(data.history.subscriptions(), 0); assert.deepEqual(h.errors, []);
  } finally { await h.close(); }
});

test("StrictMode setup/cleanup replay hydrates safely without writes or duplicate subscriptions", async () => {
  const h = await mountWorkspace(true); const data = syntheticServices("A");
  try {
    await h.render(a, data.services); assert.equal(h.value().scope.isCurrent(), true);
    assert.equal(data.history.subscriptions(), 1); assert.equal(data.tasks.subscriptions(), 1);
    assert.equal(data.writes(), 0); assert.deepEqual(h.errors, []);
  } finally { await h.close(); }
});

test("relabeling the same repository bundle with another owner fails closed", async () => {
  const h = await mountWorkspace(); const data = syntheticServices("A");
  try {
    await h.render(a, data.services);
    await assert.rejects(h.render(b, data.services), /Repositories belong to another workspace/);
    assert.doesNotMatch(h.text(), /A task/); assert.equal(data.writes(), 0);
  } finally { await h.close(); }
});

test("a new bundle cannot smuggle a repository already bound to another workspace", async () => {
  const h = await mountWorkspace(); const first = syntheticServices("A"); const second = syntheticServices("B");
  try {
    await h.render(a, first.services);
    await assert.rejects(h.render(b, { ...second.services, executionHistoryRepository: first.services.executionHistoryRepository }), /Repositories belong/);
    assert.equal(second.writes(), 0);
  } finally { await h.close(); }
});

test("a failed History initialization renders an error and never mounts canonical content", async () => {
  const h = await mountWorkspace(); const data = syntheticServices("A"); data.gates.failHistory = true;
  try {
    await h.render(a, data.services); assert.match(h.text(), /could not be loaded/);
    assert.doesNotMatch(h.text(), /A task|A goal/); assert.equal(h.renders.length, 0);
    assert.equal(data.writes(), 0); assert.equal(h.errors.length, 1);
  } finally { await h.close(); }
});

test("local and cloud workspace tags with the same UUID remount distinct canonical state", async () => {
  const h = await mountWorkspace(); const first = syntheticServices("Local"); const second = syntheticServices("Cloud");
  try {
    await h.render(a, first.services); const old = h.value().scope;
    await h.render(cloudWorkspaceIdentity("00000000-0000-4000-8000-000000000001"), second.services);
    assert.equal(old.isCurrent(), false); assert.equal(h.value().scope.identity.kind, "cloud");
    assert.equal(h.value().tasks[0].title, "Cloud task"); assert.equal(h.networkCalls(), 0);
  } finally { await h.close(); }
});
