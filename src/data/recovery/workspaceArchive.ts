import type { LocalRecord, LocalWorkspaceDatabase } from "../local/localWorkspaceDatabase";
import { LOCAL_SCHEMA_VERSION } from "../local/localWorkspaceDatabase.ts";
import {
  check, completionValid, executionValid, goalValid, habitValid, monthValid, notificationValid,
  profileValid, recordObject, taskValid, validId, validateHabits, validateMemory, validatePlanning, weekValid,
} from "../local/localRecordValidation.ts";
import { isFocusActiveSession } from "../../focus/focusSession.ts";
import { isFocusCompletionRecord } from "../../focus/focusAudit.ts";
import { localWorkspaceIdentity, workspaceKey } from "../../workspace/workspaceIdentity.ts";
import { REVISION_DOMAINS } from "../local/localRevisions.ts";
import type { TaskExecutionAuthority } from "../tasks/taskExecutionBoundary";
import type { Task, LifeGoal, MonthlyTarget, WeeklyTarget } from "../../shared/types";
import type { HabitCompletion, HabitDefinition } from "../../shared/habits";
import type { AtlasMemoryItem } from "../../atlas/memory/types";
import { DASHBOARD_DATASET, DASHBOARD_ID, validDashboardRow } from "../../personal/widgets/widgetLayout.ts";
import { PRIME_DATASET, PRIME_ID, validPlanningInputRow } from "../../atlas/prime/planningInputs.ts";

export const ARCHIVE_FORMAT = 1;
export const MAX_ARCHIVE_BYTES = 16 * 1024 * 1024;
export const MAX_ARCHIVE_RECORDS = 50_000;
const APP_RELEASE = "universal-v1.30";
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const dateTime = (value: unknown) => typeof value === "string" &&
  /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value));
export const ARCHIVE_DATASETS = [
  "tasks", "life-goals", "monthly-outcomes", "weekly-focuses", "habit-definitions",
  "habit-completions", "execution-history", "captures", "profiles", "atlas-memory",
  "notification-state", "focus-active-sessions", "local-revisions", "task-execution-receipts",
  "parent-execution-receipts", "focus-finalization-receipts",
] as const;
type Dataset = typeof ARCHIVE_DATASETS[number];
const optionalDatasets = {
  [DASHBOARD_DATASET]: { id: DASHBOARD_ID, valid: validDashboardRow },
  [PRIME_DATASET]: { id: PRIME_ID, valid: validPlanningInputRow },
} as const;
const optionalNames = [DASHBOARD_DATASET, PRIME_DATASET] as const;
type OptionalDataset = typeof optionalNames[number];
type Datasets = Record<Dataset, LocalRecord[]> & Partial<Record<OptionalDataset, LocalRecord[]>>;
type Body = {
  format: 1;
  application: string;
  schema: number;
  createdAt: string;
  workspaceId: string;
  data: Datasets;
  inventory: Record<Dataset, number> & Partial<Record<OptionalDataset, number>>;
};
export type WorkspaceArchive = Body & { digest: string };

const encoder = new TextEncoder();
const credentialField = /^(?:access_?token|refresh_?token|id_?token|authorization|api_?key|password|client_?secret|private_?key|service_?role|code_?verifier)$/i;
const credentialValue = /(?:-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:sb_secret_|ghp_|sk-proj-|AIza)[A-Za-z0-9_-]{12,}|\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b|postgres(?:ql)?:\/\/[^\s]+:[^\s]+@)/;
const dangerousField = new Set(["__proto__", "prototype", "constructor"]);

function normalized(value: unknown, depth = 0): unknown {
  check(depth <= 24);
  if (value === null || typeof value === "boolean") return value;
  if (typeof value === "string") {
    check(!credentialValue.test(value));
    return value;
  }
  if (typeof value === "number") {
    check(Number.isFinite(value) && !Object.is(value, -0));
    return value;
  }
  if (Array.isArray(value)) return Array.from(value, item => normalized(item, depth + 1));
  check(recordObject(value) && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null));
  return Object.fromEntries(Object.keys(value).sort().flatMap(key => {
    check(!dangerousField.has(key) && !credentialField.test(key));
    return value[key] === undefined ? [] : [[key, normalized(value[key], depth + 1)]];
  }));
}
export function canonicalArchiveJSON(value: unknown) { return JSON.stringify(normalized(value)); }

const validators: Partial<Record<Dataset, (record: unknown) => boolean>> = {
  tasks: taskValid, "life-goals": goalValid, "monthly-outcomes": monthValid,
  "weekly-focuses": weekValid, "habit-definitions": habitValid, "habit-completions": completionValid,
  "execution-history": executionValid, profiles: record => recordObject(record) && profileValid({ ...record, level: 1, xp: 0 })
    && !("xp" in record) && !("level" in record), "notification-state": notificationValid,
};

function validRevision(value: unknown, owner: string, domain: string) {
  return recordObject(value) && value.version === 1 && value.owner === owner &&
    value.domain === domain && validId(value.revision);
}

function validateReceipt(row: LocalRecord, record: Record<string, unknown>, owner: string) {
  check(uuid.test(row.id));
  if (row.collection === "focus-finalization-receipts") {
    check(record.sessionId === row.id && validId(record.revision) && recordObject(record.decision));
    if (record.decision.kind === "cancel") { check(record.event === null); return; }
    check(record.decision.kind === "complete" && executionValid(record.event) && isFocusCompletionRecord(record.event) &&
      record.event.metadata?.focusSessionId === row.id && record.event.metadata.durationEvidence === "user_confirmed" &&
      record.event.metadata.durationMs === record.decision.confirmedMs && validId(record.decision.confirmedMs) &&
      record.decision.confirmedMs > 0 && dateTime(record.event.createdAt));
    return;
  }
  check(record.operationId === row.id && dateTime(record.committedAt) && typeof record.changed === "boolean" &&
    validId(record.eventCount) && typeof record.xpDelta === "number" && Number.isFinite(record.xpDelta) &&
    record.xpDelta >= 0 && (record.changed ? record.eventCount > 0 : record.eventCount === 0 && record.xpDelta === 0));
  if (row.collection === "task-execution-receipts") {
    check(validId(record.taskId) && typeof record.completed === "boolean" && (record.completed || record.xpDelta === 0));
  } else {
    check(validId(record.id) && ["goal", "month", "week"].includes(String(record.parent)) &&
      ["complete", "reopen", "delete"].includes(String(record.action)) &&
      validRevision(record.tasks, owner, "tasks") && validRevision(record.planning, owner, "planning"));
  }
}

function validateDatasets(body: Body) {
  check(typeof body.workspaceId === "string" && uuid.test(body.workspaceId));
  const owner = workspaceKey(localWorkspaceIdentity(body.workspaceId));
  check(body.format === ARCHIVE_FORMAT && body.application === APP_RELEASE && body.schema === LOCAL_SCHEMA_VERSION && dateTime(body.createdAt));
  check(recordObject(body.data) && recordObject(body.inventory));
  const presentOptional = optionalNames.filter(name => Object.hasOwn(body.data, name));
  const datasetCount = ARCHIVE_DATASETS.length + presentOptional.length;
  check(Object.keys(body.data).length === datasetCount && Object.keys(body.inventory).length === datasetCount);
  for (const name of presentOptional) {
    const rows = body.data[name];
    const field = optionalDatasets[name];
    check(Array.isArray(rows) && rows.length === 1 && body.inventory[name] === 1);
    const row = rows[0];
    check(recordObject(row) && Object.keys(row).length === 3 && row.collection === name &&
      row.id === field.id && field.valid(row.value, owner));
  }
  const domain = new Map<Dataset, Record<string, unknown>[]>();
  let count = presentOptional.length;
  for (const name of ARCHIVE_DATASETS) {
    const rows = body.data[name];
    check(Array.isArray(rows) && body.inventory[name] === rows.length);
    count += rows.length;
    check(count <= MAX_ARCHIVE_RECORDS);
    const ids = new Set<string>(), orders = new Set<number>();
    const records: Record<string, unknown>[] = [];
    domain.set(name, records);
    for (const row of rows) {
      check(recordObject(row) && Object.keys(row).length === 3 && row.collection === name &&
        typeof row.id === "string" && row.id.length > 0 && row.id.length <= 128 && !ids.has(row.id) &&
        recordObject(row.value) && row.value.version === 1);
      ids.add(row.id);
      const value = row.value;
      if (name === "local-revisions") { check(REVISION_DOMAINS.some(domain => domain === row.id) && validRevision(value, owner, row.id)); continue; }
      if (name === "focus-active-sessions") {
        check(value.owner === owner && row.id === "active" && validId(value.revision) &&
          isFocusActiveSession(value.session) && uuid.test(value.session.sessionId) && value.session.accountScope === body.workspaceId);
        continue;
      }
      if (name.endsWith("-receipts")) {
        check(value.owner === owner);
        validateReceipt(row, value, owner);
        continue;
      }
      check(validId(value.order) && !orders.has(value.order));
      orders.add(value.order);
      const record = name === "captures" ? value.capture : value.record;
      check(recordObject(record));
      records.push(record);
      if (name === "captures") check(validId(record.id) && typeof record.text === "string" && dateTime(record.createdAt));
      else {
        check(value.owner === owner);
        check(validators[name]?.(record) ?? name === "atlas-memory");
      }
      if (name === "execution-history") {
        check(/^h:\d+$/.test(row.id) && validId(Number(row.id.slice(2))) && Number(record.xpAwarded) >= 0);
      } else if (name === "profiles" || name === "notification-state") check(row.id === "current");
      else check(String(record.id) === row.id);
      for (const key of ["createdAt", "completedAt", "updatedAt", "archivedAt"]) {
        if (record[key] !== undefined) check(dateTime(record[key]));
      }
    }
    if (name === "local-revisions") check(ids.size === REVISION_DOMAINS.length);
  }
  const rows = <T,>(name: Dataset) => domain.get(name)! as unknown as T[];
  const weeklyFocuses = rows<WeeklyTarget>("weekly-focuses");
  validatePlanning({ lifeGoals: rows<LifeGoal>("life-goals"), monthlyOutcomes: rows<MonthlyTarget>("monthly-outcomes"), weeklyFocuses });
  validateHabits({ habits: rows<HabitDefinition>("habit-definitions"), completions: rows<HabitCompletion>("habit-completions") });
  validateMemory(rows<AtlasMemoryItem>("atlas-memory"));
  const weeks = new Set(weeklyFocuses.map(row => row.id));
  check(rows<Task>("tasks").every(task => task.weeklyTargetId === undefined || weeks.has(task.weeklyTargetId)));
  const active = body.data["focus-active-sessions"][0]?.value as { session: { sessionId: string } } | undefined;
  if (active) check(!body.data["focus-finalization-receipts"].some(row => row.id === active.session.sessionId));
  const revisions = new Map(body.data["local-revisions"].map(row =>
    [row.id, (row.value as { revision: number }).revision]));
  for (const row of body.data["parent-execution-receipts"]) {
    const receipt = row.value as { tasks: { revision: number }; planning: { revision: number } };
    check(receipt.tasks.revision <= revisions.get("tasks")! && receipt.planning.revision <= revisions.get("planning")!);
  }
}

async function hash(value: string) {
  const bytes = encoder.encode(value);
  check(bytes.byteLength <= MAX_ARCHIVE_BYTES);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function parseWorkspaceArchive(text: string): Promise<WorkspaceArchive> {
  check(typeof text === "string" && text.length <= MAX_ARCHIVE_BYTES && encoder.encode(text).byteLength <= MAX_ARCHIVE_BYTES);
  const parsed: unknown = JSON.parse(text);
  check(recordObject(parsed) && Object.keys(parsed).length === 8 && typeof parsed.workspaceId === "string" &&
    typeof parsed.digest === "string" && /^[a-f0-9]{64}$/.test(parsed.digest));
  const archive = parsed as unknown as WorkspaceArchive;
  const { digest, ...body } = archive;
  validateDatasets(body);
  check(await hash(canonicalArchiveJSON(body)) === digest);
  return archive;
}

export async function exportWorkspaceArchive(db: LocalWorkspaceDatabase, scope: TaskExecutionAuthority): Promise<string> {
  const authorize = () => { check(db.identity.kind === "local" && scope.key === workspaceKey(db.identity)); scope.assertCurrent(); };
  authorize();
  const identity = db.identity;
  check(identity.kind === "local");
  const data = await db.transaction<Datasets>("readonly", tx => {
    const result = {} as Datasets;
    const datasets = [...ARCHIVE_DATASETS, ...optionalNames] as const;
    let pending = datasets.length;
    for (const name of datasets) tx.list(name, rows => {
      authorize();
      if (name !== DASHBOARD_DATASET && name !== PRIME_DATASET || rows.length) result[name] = rows;
      if (--pending === 0) tx.result(result);
    });
  });
  authorize();
  for (const row of data.profiles) {
    check(recordObject(row.value) && profileValid(row.value.record));
    const { xp: legacyXP, level: legacyLevel, ...preferences } = row.value.record;
    void legacyXP;
    void legacyLevel;
    row.value.record = preferences;
  }
  const body: Body = { format: ARCHIVE_FORMAT, application: APP_RELEASE, schema: LOCAL_SCHEMA_VERSION,
    createdAt: new Date().toISOString(), workspaceId: identity.workspaceId, data,
    inventory: Object.fromEntries(Object.entries(data).map(([name, rows]) => [name, rows.length])) as Body["inventory"] };
  validateDatasets(body);
  const digest = await hash(canonicalArchiveJSON(body));
  const text = canonicalArchiveJSON({ ...body, digest });
  check(encoder.encode(text).byteLength <= MAX_ARCHIVE_BYTES);
  authorize();
  return text;
}

export function archiveDownload(text: string) {
  return new Blob([text], { type: "application/json" });
}

export const ARCHIVE_PRIVACY_NOTICE = "This unencrypted archive contains personal data. Keep it somewhere private.";
