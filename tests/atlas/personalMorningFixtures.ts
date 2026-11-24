import type { AtlasCanonicalState } from "../../src/atlas/state/types.ts";

export function planningState(overrides: Partial<AtlasCanonicalState> = {}): AtlasCanonicalState {
  return { capturedAt: "2026-10-22T12:00:00.000Z",
    tasks: [
      { id: 1, title: "Synthetic linked task", priority: "high", dueDate: "2026-10-21", weeklyTargetId: 30, completed: false, createdAt: "2026-10-20T12:00:00Z" },
      { id: 2, title: "Synthetic standalone task", priority: "medium", dueDate: "2026-10-22", completed: false, createdAt: "2026-10-20T12:00:00Z" },
      { id: 3, title: "Synthetic undated task", priority: "low", completed: false, createdAt: "2026-10-20T12:00:00Z" },
    ],
    lifeGoals: [{ id: 10, title: "Synthetic Life Goal", progress: 0, completed: false, startDate: "2026-10-01", createdAt: "2026-10-01T12:00:00Z" }],
    monthlyTargets: [{ id: 20, title: "Synthetic Monthly Outcome", goalId: 10, month: 10, year: 2026, progress: 0, completed: false, createdAt: "2026-10-01T12:00:00Z" }],
    weeklyTargets: [{ id: 30, title: "Synthetic Weekly Focus", monthlyTargetId: 20, week: 4, progress: 0, completed: false, createdAt: "2026-10-19T12:00:00Z" }],
    habitDefinitions: [{ id: 40, name: "Synthetic Thursday habit", activeDays: ["thursday"], startDate: "2026-10-01", archived: false, createdAt: "2026-10-01T12:00:00Z", updatedAt: "2026-10-01T12:00:00Z" }],
    habitCompletions: [], executionHistory: [], captures: [],
    profile: { name: "Synthetic", occupation: "Test", timezone: "UTC", theme: "dark", atlasPersonality: "Professional", level: 1, xp: 0 }, ...overrides };
}
