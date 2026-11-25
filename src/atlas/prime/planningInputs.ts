import { recordObject } from "../../data/local/localRecordValidation.ts";

export const PRIME_DATASET = "atlas-planning-inputs";
export const PRIME_ID = "current";
export const MAX_EFFORTS = 500;
export type ActivityKey = `task:${number}` | `habit:${number}`;

export interface MinuteWindow {
  readonly start: number;
  readonly end: number;
}
export interface Commitment extends MinuteWindow {
  readonly label: string;
  readonly kind: "fixed" | "protected" | "event";
  readonly activity: ActivityKey | null;
}
export interface Effort {
  readonly activity: ActivityKey;
  readonly minimum: number;
  readonly maximum: number;
  readonly split: boolean;
  readonly dependsOn: readonly number[];
}
export interface CapacityDay {
  readonly date: string;
  readonly zone: string;
  readonly minutes: number | null;
  readonly windows: readonly MinuteWindow[];
  readonly commitments: readonly Commitment[];
}
export interface PlanningInputs {
  readonly day: CapacityDay | null;
  readonly effort: readonly Effort[];
  readonly breakMinutes: number;
  readonly bufferMinutes: number;
  readonly futureDays?: readonly CapacityDay[];
  readonly orderPreference?: { readonly enabled: boolean; readonly order: "shorter-first" };
}
export interface PlanningInputRow {
  readonly version: 1;
  readonly owner: string;
  readonly revision: number;
  readonly inputs: PlanningInputs;
}

export const EMPTY_PLANNING_INPUTS: PlanningInputs = {
  day: null, effort: [], breakMinutes: 0, bufferMinutes: 0,
};
export const isInteger = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max && !Object.is(value, -0);

export function primeDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  const instant = new Date(value + "T00:00:00Z");
  return Number.isFinite(instant.getTime()) && instant.toISOString().slice(0, 10) === value;
}

function exactKeys(value: unknown, fields: readonly string[]): value is Record<string, unknown> {
  return recordObject(value) && Object.keys(value).length === fields.length && fields.every(field => Object.hasOwn(value, field));
}
function listOf<T>(value: unknown, size: number, valid: (item: unknown) => item is T): value is T[] {
  return Array.isArray(value) && value.length <= size && Array.from(value).every(valid);
}
function validZone(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 80 || !/^[A-Za-z][A-Za-z0-9_+/-]*$/.test(value)) return false;
  try { new Intl.DateTimeFormat("en", { timeZone: value }); return true; }
  catch { return false; }
}
export function validActivity(value: unknown): value is ActivityKey {
  if (typeof value !== "string" || !/^(task|habit):[1-9]\d{0,15}$/.test(value)) return false;
  return isInteger(Number(value.split(":")[1]), 1, Number.MAX_SAFE_INTEGER);
}
function validBounds(start: unknown, end: unknown): boolean {
  return isInteger(start, 0, 1439) && isInteger(end, 1, 1440) && start < end;
}
export function validCommitment(value: unknown): value is Commitment {
  return exactKeys(value, ["start", "end", "label", "kind", "activity"]) &&
    validBounds(value.start, value.end) && typeof value.label === "string" && !!value.label.trim() &&
    value.label.length <= 120 && (value.kind === "fixed" || value.kind === "protected" || value.kind === "event") &&
    (value.activity === null || validActivity(value.activity));
}
export function validEffort(value: unknown): value is Effort {
  return exactKeys(value, ["activity", "minimum", "maximum", "split", "dependsOn"]) && validActivity(value.activity) &&
    isInteger(value.minimum, 1, 1440) && isInteger(value.maximum, value.minimum, 1440) && typeof value.split === "boolean" &&
    listOf(value.dependsOn, 12, (id): id is number => isInteger(id, 1, Number.MAX_SAFE_INTEGER)) &&
    new Set(value.dependsOn).size === value.dependsOn.length;
}
export function validCapacityDay(value: unknown): value is CapacityDay {
  return exactKeys(value, ["date", "zone", "minutes", "windows", "commitments"]) &&
    primeDate(value.date) && validZone(value.zone) && (value.minutes === null || isInteger(value.minutes, 0, 1440)) &&
    listOf(value.windows, 12, (window): window is MinuteWindow =>
      exactKeys(window, ["start", "end"]) && validBounds(window.start, window.end)) &&
    listOf(value.commitments, 30, validCommitment) &&
    new Set(value.commitments.flatMap(item => item.activity === null ? [] : [item.activity])).size ===
      value.commitments.filter(item => item.activity !== null).length;
}
export function validPlanningInputs(value: unknown): value is PlanningInputs {
  if (!recordObject(value)) return false;
  return exactKeys(value, ["day", "effort", "breakMinutes", "bufferMinutes",
    ...(Object.hasOwn(value, "futureDays") ? ["futureDays"] : []),
    ...(Object.hasOwn(value, "orderPreference") ? ["orderPreference"] : [])]) &&
    (value.day === null || validCapacityDay(value.day)) && listOf(value.effort, MAX_EFFORTS, validEffort) &&
    new Set(value.effort.map(item => item.activity)).size === value.effort.length &&
    isInteger(value.breakMinutes, 0, 120) && isInteger(value.bufferMinutes, 0, 1440) &&
    (!Object.hasOwn(value, "futureDays") || (listOf(value.futureDays, 6, validCapacityDay) &&
      new Set(value.futureDays.map(item => item.date)).size === value.futureDays.length)) &&
    (!Object.hasOwn(value, "orderPreference") || (exactKeys(value.orderPreference, ["enabled", "order"]) &&
      typeof value.orderPreference.enabled === "boolean" && value.orderPreference.order === "shorter-first"));
}
export function validPlanningInputRow(value: unknown, owner: string): value is PlanningInputRow {
  return exactKeys(value, ["version", "owner", "revision", "inputs"]) && value.version === 1 &&
    value.owner === owner && isInteger(value.revision, 1, Number.MAX_SAFE_INTEGER) && validPlanningInputs(value.inputs);
}
