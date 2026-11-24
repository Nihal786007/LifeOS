import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import type { ComponentType } from "react";
import { planningState } from "./personalMorningFixtures.ts";
import { AtlasAIOrchestrator } from "../../src/atlas/orchestration/AtlasAIOrchestrator.ts";
import { composeDailyPlan } from "../../src/atlas/dailyPlan/composeDailyPlan.ts";
import { executionFixture } from "../data/localExecutionFixtures.ts";
import { localA, localB } from "../data/localIndexedDBFixtures.ts";
import { mountWorkspace } from "../workspace/workspaceHarness.ts";
import type { PersonalMorningBrief } from "../../src/personal/PersonalMorningBrief";

const atlas = new AtlasAIOrchestrator(null);
const brief = (state = planningState()) => composeDailyPlan(state, atlas.buildDeterministicPackage(state))!;

test("Personal ATLAS can compose a new empty workspace without giving fictional work", async t => {
  const request = t.mock.method(globalThis, "fetch", async () => { throw Error("No model transport"); });
  const state = planningState({ tasks: [], lifeGoals: [], monthlyTargets: [], weeklyTargets: [], habitDefinitions: [] });
  assert.deepEqual(brief(state).sequence, []);
  assert.deepEqual(brief(state).habits, []);
  assert.match(brief(state).nextStep, /Nothing will be added automatically/);
  assert.equal(request.mock.callCount(), 0);
});

test("Personal ATLAS uses actual Priority Engine order and canonical Goal relationships", () => {
  const state = planningState();
  const trusted = atlas.buildDeterministicPackage(state);
  const before = structuredClone(state);
  const result = composeDailyPlan(state, trusted)!;
  assert.equal(result.sequence[0].id, trusted.intelligenceReport.priorities.rankedTasks[0].taskId);
  const linked = result.sequence.find(task => task.id === 1)!;
  assert.deepEqual(linked.alignment.map(entry => entry.id), [30, 20, 10]);
  assert.equal(linked.due, "overdue");
  assert.ok(result.warnings.some(warning => warning.id === "overdue-task-backlog"));
  assert.deepEqual(state, before);
});

test("completed, missing and duplicate references cannot enter the Personal morning brief", () => {
  const state = planningState();
  const prior = atlas.buildDeterministicPackage(state);
  const changed = { ...state, tasks: [{ ...state.tasks[0], completed: true }, state.tasks[2], state.tasks[2]] };
  assert.deepEqual(composeDailyPlan(changed, prior)!.sequence, []);
  assert.equal(composeDailyPlan({ ...state, capturedAt: "2026-10-23T12:00:00.000Z" }, prior), null);
});

test("changed priorities recompute the brief without estimated capacity or timing", () => {
  const state = planningState({ tasks: planningState().tasks.map(task => ({ ...task, weeklyTargetId: undefined, dueDate: undefined })) });
  const updated = { ...state, tasks: state.tasks.map(task => ({ ...task, priority: task.id === 3 ? "high" as const : "low" as const })) };
  assert.notEqual(brief(state).sequence[0].id, brief(updated).sequence[0].id);
  assert.equal(brief(updated).sequence[0].id, 3);
  assert.match(brief(updated).limitations.join(" "), /not a timed schedule/);
  assert.equal("freeMinutes" in brief(updated), false);
});

test("scheduled habits and completion are factual, and malformed dates are unknown", () => {
  const state = planningState();
  const result = brief({ ...state, tasks: state.tasks.map(task => task.id === 1 ? { ...task, dueDate: "2026-02-30" } : task),
    habitCompletions: [{ id: 41, habitId: 40, date: "2026-10-22", completedAt: "2026-10-22T09:00:00Z" }] });
  assert.equal(result.sequence.find(task => task.id === 1)?.due, "unknown");
  assert.equal(result.warnings.some(warning => warning.id === "overdue-task-backlog"), false);
  assert.equal(result.habits[0].completed, true);
});

test("competing goals retain only relationships backed by recorded links", () => {
  const state = planningState();
  const other = { ...state.lifeGoals[0], id: 99, title: state.tasks[0].title };
  const planned = brief({ ...state, lifeGoals: [other, ...state.lifeGoals] });
  assert.equal(planned.sequence.find(task => task.id === 1)?.alignment.find(link => link.kind === "Life Goal")?.id, 10);
  assert.equal(brief({ ...state, lifeGoals: [other] }).sequence.find(task => task.id === 1)?.alignment.some(link => link.kind === "Life Goal"), false);
});

test("mounted Personal morning view is fresh after workspace switch and navigation never mutates", async t => {
  const f = executionFixture(t), a = f.make(), b = f.make(localB), h = await mountWorkspace();
  try {
    await f.seed(a);
    await b.services.taskRepository.replace([{ id: 55, title: "Synthetic B exclusive", priority: "high", completed: false,
      createdAt: "2026-10-22T12:00:00Z" }]);
    const Component = h.load("src/personal/PersonalMorningBrief.tsx").PersonalMorningBrief as ComponentType<Parameters<typeof PersonalMorningBrief>[0]>;
    const navigate = t.mock.fn();
    const ui = createElement(Component, { orchestrator: atlas, navigate });
    async function ready(needle: string) {
      for (let i = 0; i < 100 && !h.text().includes(needle); i++) {
        await h.flush(() => new Promise<void>(resolve => setImmediate(resolve)));
      }
      assert.ok(h.text().includes(needle));
    }
    await h.render(localA, a.services, ui);
    await ready("Synthetic Task 4");
    const click = (text: string) => [...h.document.querySelectorAll("button")].find(button => button.textContent === text)!.click();
    await h.flush(() => click("Refresh brief"));
    await h.flush(() => click("Open Tasks"));
    assert.equal(navigate.mock.calls[0].arguments[0], "tasks");
    assert.equal((await a.services.taskRepository.readCurrent()).length, 2);
    assert.deepEqual(await a.services.executionHistoryRepository.readCurrent(), []);
    await h.render(localB, b.services, ui);
    await ready("Synthetic B exclusive");
    assert.ok(!h.text().includes("Synthetic Task 4"));
    assert.equal(h.networkCalls(), 0);
    assert.deepEqual(h.errors, []);
  } finally { await h.close(); }
});
