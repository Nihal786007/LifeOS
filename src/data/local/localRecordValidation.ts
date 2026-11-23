import { isAtlasMemoryCollection } from "../../atlas/memory/types.ts";
import type { AtlasMemoryItem } from "../../atlas/memory/types";
import type { Task, LifeGoal, MonthlyTarget, WeeklyTarget, UserProfile } from "../../shared/types";
import type { HabitDefinition, HabitCompletion, HabitState } from "../../shared/habits";
import type { ExecutionRecord } from "../../shared/execution";
import type { PlanningRepositoryState } from "../planning/asyncPlanningRepository";
import type { NotificationPersistedState } from "../notifications/notificationStateRepository";
import { LocalStorageError } from "./localStorageError.ts";

export const recordObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown) => typeof value === "string";
const optionalText = (value: unknown) => value === undefined || text(value);
export const validId = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const optionalId = (value: unknown) => value === undefined || validId(value);
const finite = (value: unknown) => typeof value === "number" && Number.isFinite(value);
const base = (v: unknown): v is Record<string, unknown> => recordObject(v) && validId(v.id) && text(v.createdAt);
const completed = (v: Record<string, unknown>) => typeof v.completed === "boolean" && optionalText(v.completedAt);
export const taskValid = (v: unknown): v is Task => base(v) && text(v.title) && optionalText(v.description) && optionalText(v.dueDate) &&
  typeof v.priority === "string" && ["low", "medium", "high"].includes(v.priority) && optionalId(v.weeklyTargetId) && completed(v);
export const goalValid = (v: unknown): v is LifeGoal => base(v) && text(v.title) && optionalText(v.description) && finite(v.progress) &&
  completed(v) && text(v.startDate) && optionalText(v.targetDate);
export const monthValid = (v: unknown): v is MonthlyTarget => base(v) && text(v.title) && finite(v.progress) && completed(v) &&
  Number.isInteger(v.month) && Number(v.month) >= 1 && Number(v.month) <= 12 && Number.isInteger(v.year) && optionalId(v.goalId);
export const weekValid = (v: unknown): v is WeeklyTarget => base(v) && text(v.title) && finite(v.progress) && completed(v) &&
  Number.isInteger(v.week) && Number(v.week) >= 1 && Number(v.week) <= 5 && optionalId(v.monthlyTargetId) &&
  optionalText(v.weekStartDate) && optionalText(v.weekEndDate);
const days = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
export const habitValid = (v: unknown): v is HabitDefinition => base(v) && text(v.name) && optionalText(v.description) &&
  Array.isArray(v.activeDays) && v.activeDays.length > 0 && v.activeDays.every(day => days.includes(day)) &&
  text(v.startDate) && typeof v.archived === "boolean" && optionalText(v.archivedAt) && text(v.updatedAt);
export const completionValid = (v: unknown): v is HabitCompletion => recordObject(v) && validId(v.id) && validId(v.habitId) && text(v.date) && text(v.completedAt);
const historyTypes = ["task_completed", "task_uncompleted", "task_deleted", "weekly_completed", "weekly_uncompleted", "weekly_deleted",
  "monthly_completed", "monthly_uncompleted", "monthly_deleted", "life_goal_completed", "life_goal_uncompleted", "life_goal_deleted",
  "habit_completed", "habit_uncompleted", "xp_earned", "achievement_unlocked", "system"];
export const executionValid = (v: unknown): v is ExecutionRecord => base(v) && validId(v.entityId) && typeof v.type === "string" && historyTypes.includes(v.type) &&
  text(v.title) && optionalText(v.description) && finite(v.xpAwarded) && optionalText(v.icon) && optionalText(v.color) &&
  (v.metadata === undefined || recordObject(v.metadata));
export const profileValid = (v: unknown): v is UserProfile => recordObject(v) && text(v.name) && text(v.occupation) && text(v.timezone) &&
  typeof v.theme === "string" && ["dark", "light"].includes(v.theme) && typeof v.atlasPersonality === "string" && ["Professional", "Friendly", "Motivational"].includes(v.atlasPersonality) && finite(v.level) && finite(v.xp);
export const notificationValid = (v: unknown): v is NotificationPersistedState => recordObject(v) && Array.isArray(v.readIds) && v.readIds.every(text) &&
  Array.isArray(v.dismissedIds) && v.dismissedIds.every(text) && recordObject(v.preferences) &&
  ["tasks", "habits", "planning", "xp", "atlas"].every(key => typeof (v.preferences as Record<string, unknown>)[key] === "boolean");

export function check(condition: unknown): asserts condition { if (!condition) throw new LocalStorageError("invalid-record"); }
export function copy<T>(value: T): T { try { return structuredClone(value); } catch { throw new LocalStorageError("invalid-record"); } }
export function collection<T>(rows: unknown, valid: (value: unknown) => value is T, id: (value: T) => unknown, duplicates = false): asserts rows is T[] {
  check(Array.isArray(rows) && rows.every(valid)); if (!duplicates) check(new Set(rows.map(id)).size === rows.length);
}
export function validatePlanning(state: PlanningRepositoryState) {
  check(recordObject(state));
  collection(state.lifeGoals, goalValid, v => v.id); collection(state.monthlyOutcomes, monthValid, v => v.id); collection(state.weeklyFocuses, weekValid, v => v.id);
  const goals = new Set(state.lifeGoals.map(v => v.id)), months = new Set(state.monthlyOutcomes.map(v => v.id));
  check(state.monthlyOutcomes.every(v => v.goalId === undefined || goals.has(v.goalId)));
  check(state.weeklyFocuses.every(v => v.monthlyTargetId === undefined || months.has(v.monthlyTargetId)));
}
export function validateHabits(state: HabitState) {
  check(recordObject(state));
  collection(state.habits, habitValid, v => v.id); collection(state.completions, completionValid, v => v.id);
  const ids = new Set(state.habits.map(v => v.id)); check(state.completions.every(v => ids.has(v.habitId)));
}
export function validateMemory(rows: readonly AtlasMemoryItem[]) { check(isAtlasMemoryCollection(rows)); }
