import { AtlasIntelligenceCoordinator } from "../../src/atlas/coordinator/atlasIntelligenceCoordinator.ts";
import { buildLifeSnapshot, primeClock } from "../../src/atlas/prime/lifeSnapshot.ts";
import { EMPTY_PLANNING_INPUTS, type CapacityDay, type Effort, type PlanningInputs } from "../../src/atlas/prime/planningInputs.ts";
import type { AtlasCanonicalState } from "../../src/atlas/state/types";
import type { Task, LifeGoal } from "../../src/shared/types";

const instant = new Date(2040, 5, 12, 8, 0);
export const capturedAt = instant.toISOString();
export const clock = primeClock(instant);
export const day = (patch: Partial<CapacityDay> = {}): CapacityDay => ({
  date: clock.date, zone: clock.zone, minutes: 180, windows: [], commitments: [], ...patch,
});
export function task(id: number, patch: Partial<Task> = {}): Task {
  return { id, title: `Task ${id}`, createdAt: capturedAt, completed: false, priority: "medium", ...patch };
}
export function goal(id: number, patch: Partial<LifeGoal> = {}): LifeGoal {
  return { id, title: `Goal ${id}`, progress: 0, completed: false, startDate: clock.date, targetDate: "2040-06-30",
    createdAt: capturedAt, ...patch };
}
export const estimate = (id: number, maximum: number, patch: Partial<Effort> = {}): Effort =>
  ({ activity: `task:${id}`, minimum: maximum, maximum, split: false, dependsOn: [], ...patch });
export function stateOf(patch: Partial<AtlasCanonicalState> = {}): AtlasCanonicalState {
  return { capturedAt, tasks: [], lifeGoals: [], monthlyTargets: [], weeklyTargets: [],
    habitDefinitions: [], habitCompletions: [], captures: [], executionHistory: [],
    profile: { name: "Synthetic", occupation: "Student", timezone: clock.zone, theme: "dark", atlasPersonality: "Professional", xp: 0, level: 1 },
    ...patch };
}
export function planning(patch: Partial<PlanningInputs> = {}): PlanningInputs {
  return { ...EMPTY_PLANNING_INPUTS, day: day(), ...patch };
}
export function snapshot(state: AtlasCanonicalState, inputs: PlanningInputs = planning(), time = clock) {
  return buildLifeSnapshot(state, new AtlasIntelligenceCoordinator().createReport(state), null, inputs, time);
}
export function student() {
  return stateOf({
    lifeGoals: [goal(1), goal(2)],
    monthlyTargets: [1, 2].map(id => ({ id, title: `Outcome ${id}`, goalId: id, month: 6, year: 2040, completed: false, progress: 0, createdAt: capturedAt })),
    weeklyTargets: [1, 2].map(id => ({ id, title: `Focus ${id}`, week: 2, monthlyTargetId: id, completed: false, progress: 0, createdAt: capturedAt })),
    tasks: [task(1, { weeklyTargetId: 1, dueDate: clock.date }), task(2, { weeklyTargetId: 2 }),
      task(3, { weeklyTargetId: 1, completed: true, completedAt: capturedAt }), task(4)],
  });
}
export function largeWorkspace(size = 500) {
  const tasks = Array.from({ length: size }, (_, index) => task(index + 1, {
    ...(index % 11 === 0 ? { dueDate: clock.date } : {}),
    priority: index % 3 === 0 ? "high" : "medium",
  }));
  const entries = tasks.map(item => estimate(item.id, 10 + item.id % 46,
    { dependsOn: item.id % 8 === 0 ? [item.id - 1] : [], split: item.id % 3 === 0 }));
  return { state: stateOf({ tasks }), inputs: planning({ day: day({ minutes: 540, windows: [{ start: 510, end: 1140 }],
    commitments: [{ start: 720, end: 755, kind: "protected", label: "Lunch", activity: null }] }),
    bufferMinutes: 20, breakMinutes: 3, effort: entries }) };
}
