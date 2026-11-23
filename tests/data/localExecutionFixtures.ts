import type { TestContext } from "node:test";
import { indexedFixture, localA } from "./localIndexedDBFixtures.ts";
import { createLocalDataServices } from "../../src/data/local/createLocalDataServices.ts";
import { workspaceKey } from "../../src/workspace/workspaceIdentity.ts";
import type { WorkspaceIdentity } from "../../src/workspace/workspaceIdentity";
import type { TaskExecutionCommand } from "../../src/data/tasks/taskExecutionBoundary";
import type { Task, LifeGoal, MonthlyTarget, WeeklyTarget } from "../../src/shared/types";

export const stamp = "2026-11-23T08:00:00.000Z";
export const task = (id = 4): Task => ({ id, title: `Synthetic Task ${id}`, priority: "high", completed: false, createdAt: stamp });
export const goal: LifeGoal = { id: 1, title: "Synthetic Goal", progress: 0, completed: false, startDate: "2026-11-01", createdAt: stamp };
export const month: MonthlyTarget = { id: 2, title: "Synthetic Month", progress: 0, completed: false, month: 11, year: 2026, goalId: 1, createdAt: stamp };
export const week: WeeklyTarget = { id: 3, title: "Synthetic Week", progress: 0, completed: false, week: 4, monthlyTargetId: 2, createdAt: stamp };
export const command = (n = 1, completed = true, taskId = 4): TaskExecutionCommand => ({ operationId: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`, taskId, completed });
export function executionFixture(t: TestContext) {
  const f = indexedFixture(t); const bundles: ReturnType<typeof createLocalDataServices>[] = [];
  const make = (identity: WorkspaceIdentity = localA) => { const b = createLocalDataServices(identity, { factory: f.factory, channelFactory: null }); bundles.push(b); return b; };
  t.after(() => { for (const b of bundles) b.close(); });
  const authority = (identity: WorkspaceIdentity = localA) => {
    let active = true; return { key: workspaceKey(identity), assertCurrent: () => { if (!active) throw new Error("Synthetic retired workspace"); }, retire: () => { active = false; } };
  };
  const seed = async (b: ReturnType<typeof make>, linked = false) => {
    await b.initialize();
    if (linked) await b.services.planningRepository.replace({ lifeGoals: [goal], monthlyOutcomes: [month], weeklyFocuses: [week] });
    await b.services.taskRepository.replace([{ ...task(), ...(linked ? { weeklyTargetId: 3 } : {}) }, task(5)]);
  };
  return { f, make, seed, authority };
}
