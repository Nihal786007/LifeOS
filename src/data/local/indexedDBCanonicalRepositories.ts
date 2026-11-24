import type { Task, LifeGoal, MonthlyTarget, WeeklyTarget, UserProfile } from "../../shared/types";
import type { HabitDefinition, HabitCompletion, HabitState } from "../../shared/habits";
import type { ExecutionRecord } from "../../shared/execution";
import type { AtlasMemoryItem } from "../../atlas/memory/types";
import type { AsyncTaskRepository, TaskRepositoryEvent } from "../tasks/asyncTaskRepository";
import type { AsyncPlanningRepository, PlanningRepositoryState, PlanningRepositoryEvent } from "../planning/asyncPlanningRepository";
import type { AsyncHabitRepository, HabitRepositoryEvent } from "../habits/asyncHabitRepository";
import type { AsyncExecutionHistoryRepository, ExecutionHistoryRepositoryEvent } from "../execution/asyncExecutionHistoryRepository";
import type { AsyncProfileRepository, ProfileRepositoryEvent } from "../profile/asyncProfileRepository";
import type { AsyncAtlasMemoryRepository } from "../atlasMemory/asyncAtlasMemoryRepository";
import type { AsyncNotificationStateRepository } from "../notifications/asyncNotificationStateRepository";
import type { NotificationPersistedState } from "../notifications/notificationStateRepository";
import { LocalWorkspaceDatabase } from "./localWorkspaceDatabase.ts";
import { LocalOrderedCollection, LocalRepositoryScope } from "./localRepositorySupport.ts";
import { check, copy, collection, taskValid, goalValid, monthValid, weekValid, habitValid, completionValid,
  executionValid, profileValid, notificationValid, validatePlanning, validateHabits, validateMemory, validId } from "./localRecordValidation.ts";
import { LocalStorageError, storageError } from "./localStorageError.ts";
import type { TaskExecutionBoundary } from "../tasks/taskExecutionBoundary";

const id = (row: { id: number | string }) => String(row.id);
const goals = (db: LocalWorkspaceDatabase) => new LocalOrderedCollection<LifeGoal>(db, "life-goals", rows => collection(rows, goalValid, id), id);
const months = (db: LocalWorkspaceDatabase) => new LocalOrderedCollection<MonthlyTarget>(db, "monthly-outcomes", rows => collection(rows, monthValid, id), id);
const weeks = (db: LocalWorkspaceDatabase) => new LocalOrderedCollection<WeeklyTarget>(db, "weekly-focuses", rows => collection(rows, weekValid, id), id);

export class IndexedDBTaskRepository implements AsyncTaskRepository {
  readonly execution?: TaskExecutionBoundary;
  private readonly db: LocalWorkspaceDatabase;
  private readonly rows; readonly scope;
  constructor(db: LocalWorkspaceDatabase, execution?: TaskExecutionBoundary) {
    this.execution = execution;
    this.db = db;
    this.rows = new LocalOrderedCollection<Task>(db, "tasks", rows => collection(rows, taskValid, id), id);
    this.scope = new LocalRepositoryScope(db, ["tasks", "weekly-focuses"]);
  }
  private read() { return this.db.transaction<Task[]>("readonly", tx => this.rows.valuesIn(tx, rows => weeks(this.db).valuesIn(tx, parents => {
    check(rows.every(row => row.weeklyTargetId === undefined || parents.some(parent => parent.id === row.weeklyTargetId))); tx.result(rows);
  }))); }
  initialize(onPhase?: (phase: "opening" | "migration") => void) { onPhase?.("opening"); return this.readCurrent(); }
  async readCurrent() { await this.execution?.settle(); return this.scope.read(() => this.read()); }
  async waitForPersistence() {
    await this.execution?.settle();
    const phase = this.execution?.getStatus().phase;
    if (phase === "failed" || phase === "unknown") throw new LocalStorageError("transaction-failed");
    await this.scope.flush();
  }
  replace(rows: Task[]) {
    const snapshot = copy(rows); collection(snapshot, taskValid, id);
    return this.scope.run(() => this.db.transaction<void>("readwrite", tx => weeks(this.db).valuesIn(tx, parents => {
      check(snapshot.every(row => row.weeklyTargetId === undefined || parents.some(parent => parent.id === row.weeklyTargetId)));
      this.rows.replaceIn(tx, snapshot);
    })));
  }
  subscribe(listener: (event: TaskRepositoryEvent) => void) { return this.scope.watch(() => this.read(), tasks => listener({ type: "tasks", tasks }), error => listener({ type: "error", error })); }
  dispose() { this.scope.dispose(); }
}

export class IndexedDBPlanningRepository implements AsyncPlanningRepository {
  private readonly db: LocalWorkspaceDatabase;
  readonly scope;
  constructor(db: LocalWorkspaceDatabase) { this.db = db; this.scope = new LocalRepositoryScope(db, ["life-goals", "monthly-outcomes", "weekly-focuses"]); }
  private read() { return this.db.transaction<PlanningRepositoryState>("readonly", tx => goals(this.db).valuesIn(tx, lifeGoals => months(this.db).valuesIn(tx, monthlyOutcomes => weeks(this.db).valuesIn(tx, weeklyFocuses => {
    const state = { lifeGoals, monthlyOutcomes, weeklyFocuses }; validatePlanning(state); tx.result(state);
  })))); }
  initialize(onPhase?: (phase: "opening" | "migration") => void) { onPhase?.("opening"); return this.scope.read(() => this.read()); }
  replace(state: PlanningRepositoryState) {
    const snapshot = copy(state); validatePlanning(snapshot);
    return this.scope.run(() => this.db.transaction<void>("readwrite", tx => {
      goals(this.db).replaceIn(tx, snapshot.lifeGoals); months(this.db).replaceIn(tx, snapshot.monthlyOutcomes); weeks(this.db).replaceIn(tx, snapshot.weeklyFocuses);
    }));
  }
  subscribe(listener: (event: PlanningRepositoryEvent) => void) { return this.scope.watch(() => this.read(), state => listener({ type: "planning", state }), error => listener({ type: "error", error })); }
  dispose() { this.scope.dispose(); }
}

export class IndexedDBHabitRepository implements AsyncHabitRepository {
  private readonly db: LocalWorkspaceDatabase;
  readonly scope; private readonly habits; private readonly completions;
  constructor(db: LocalWorkspaceDatabase) {
    this.db = db;
    this.habits = new LocalOrderedCollection<HabitDefinition>(db, "habit-definitions", rows => collection(rows, habitValid, id), id);
    this.completions = new LocalOrderedCollection<HabitCompletion>(db, "habit-completions", rows => collection(rows, completionValid, id), id);
    this.scope = new LocalRepositoryScope(db, ["habit-definitions", "habit-completions"]);
  }
  private read() { return this.db.transaction<HabitState>("readonly", tx => this.habits.valuesIn(tx, habits => this.completions.valuesIn(tx, completions => {
    const state = { habits, completions }; validateHabits(state); tx.result(state);
  }))); }
  initialize(onPhase?: (phase: "opening" | "migration") => void) { onPhase?.("opening"); return this.scope.read(() => this.read()); }
  replace(state: HabitState) {
    const snapshot = copy(state); validateHabits(snapshot);
    return this.scope.run(() => this.db.transaction<void>("readwrite", tx => {
      this.habits.replaceIn(tx, snapshot.habits); this.completions.replaceIn(tx, snapshot.completions);
    }));
  }
  subscribe(listener: (event: HabitRepositoryEvent) => void) { return this.scope.watch(() => this.read(), state => listener({ type: "habits", state }), error => listener({ type: "error", error })); }
  dispose() { this.scope.dispose(); }
}

export class IndexedDBExecutionHistoryRepository implements AsyncExecutionHistoryRepository {
  private readonly db: LocalWorkspaceDatabase;
  readonly scope; private readonly rows;
  constructor(db: LocalWorkspaceDatabase) {
    this.db = db;
    // Canonical execution IDs deliberately need not be unique; physical occurrences are separate.
    this.rows = new LocalOrderedCollection<ExecutionRecord>(db, "execution-history", rows => collection(rows, executionValid, id, true));
    this.scope = new LocalRepositoryScope(db, ["execution-history"]);
  }
  initialize(onPhase?: (phase: "opening" | "migration") => void) { onPhase?.("opening"); return this.readCurrent(); }
  readCurrent() { return this.scope.read(() => this.rows.read()); }
  waitForPersistence() { return this.scope.flush(); }
  replace(records: ExecutionRecord[]) {
    const snapshot = copy(records); collection(snapshot, executionValid, id, true);
    return this.scope.run(() => this.db.transaction<ExecutionRecord[]>("readwrite", tx => this.rows.replaceIn(tx, snapshot, () => tx.result(snapshot))));
  }
  append(records: ExecutionRecord[]) {
    const snapshot = copy(records); collection(snapshot, executionValid, id, true);
    return this.scope.run(() => this.db.transaction<ExecutionRecord[]>("readwrite", tx => this.rows.readIn(tx, existing => {
      check(existing.every(row => /^h:\d+$/.test(row.key) && Number.isSafeInteger(Number(row.key.slice(2)))));
      const next = existing.reduce((max, row) => Math.max(max, Number(row.key.slice(2))), -1) + 1;
      check(Number.isSafeInteger(next + snapshot.length));
      existing.forEach((row, index) => this.rows.putIn(tx, row.key, row.record, index + snapshot.length));
      snapshot.forEach((row, index) => this.rows.putIn(tx, `h:${next + index}`, row, index, true));
      tx.result([...snapshot, ...existing.map(row => row.record)]);
    })));
  }
  remove(recordId: number) {
    check(validId(recordId));
    return this.scope.run(() => this.db.transaction<ExecutionRecord[]>("readwrite", tx => this.rows.readIn(tx, existing => {
      for (const row of existing) if (row.record.id === recordId) tx.remove(this.rows.name, row.key);
      tx.result(existing.filter(row => row.record.id !== recordId).map(row => row.record));
    })));
  }
  async clear() { await this.replace([]); }
  subscribe(listener: (event: ExecutionHistoryRepositoryEvent) => void) { return this.scope.watch(() => this.rows.read(), records => listener({ type: "history", records }), error => listener({ type: "error", error })); }
  dispose() { this.scope.dispose(); }
}

export class IndexedDBProfileRepository implements AsyncProfileRepository {
  private readonly db: LocalWorkspaceDatabase;
  readonly scope; private readonly rows;
  constructor(db: LocalWorkspaceDatabase) {
    this.db = db;
    this.rows = new LocalOrderedCollection<UserProfile>(db, "profiles", rows => { collection(rows, profileValid, () => "current"); check(rows.length <= 1); }, () => "current");
    this.scope = new LocalRepositoryScope(db, ["profiles"]);
  }
  private async read() { return (await this.rows.read())[0] ?? null; }
  initialize(onPhase?: (phase: "opening" | "migration") => void) { onPhase?.("opening"); return this.scope.read(() => this.read()); }
  replace(profile: UserProfile) {
    const snapshot = copy(profile); check(profileValid(snapshot));
    return this.scope.run(() => this.db.transaction<UserProfile>("readwrite", tx => this.rows.replaceIn(tx, [snapshot], () => tx.result(snapshot))));
  }
  subscribe(listener: (event: ProfileRepositoryEvent) => void) { return this.scope.watch(() => this.read(), profile => listener({ type: "profile", profile }), error => listener({ type: "error", error })); }
  dispose() { this.scope.dispose(); }
}

class CachedLocalState<T, R> {
  private readonly db: LocalWorkspaceDatabase;
  private readonly rows: LocalOrderedCollection<R>;
  private readonly encode: (value: T) => R[];
  private readonly decode: (rows: R[]) => T;
  private readonly validate: (value: T) => void;
  readonly scope; private phase: "uninitialized" | "opening" | "hydrated" | "error" = "uninitialized";
  private error: Error | null = null; private initialized = false; private cache: T; private pending = 0;
  private readonly listeners = new Set<() => void>(); private stop?: () => void;
  constructor(db: LocalWorkspaceDatabase, rows: LocalOrderedCollection<R>, initial: T,
    encode: (value: T) => R[], decode: (rows: R[]) => T, validate: (value: T) => void) {
    this.db = db; this.rows = rows; this.encode = encode; this.decode = decode; this.validate = validate;
    this.scope = new LocalRepositoryScope(db, [rows.name]); this.cache = copy(initial);
  }
  async initialize(onPhase?: (phase: "opening" | "migration") => void) {
    this.scope.assertCurrent(); this.phase = "opening"; onPhase?.("opening");
    try { this.cache = await this.scope.read(async () => this.decode(await this.rows.read())); this.initialized = true; this.phase = "hydrated"; this.error = null;
      this.stop ??= this.scope.watch(async () => this.decode(await this.rows.read()), value => {
        if (!this.pending) { this.cache = value; this.phase = "hydrated"; this.error = null; this.notify(); }
      }, error => { this.phase = "error"; this.error = error; this.notify(); });
      return this.load();
    } catch (error) { this.phase = "error"; this.error = storageError(error, "transaction-failed"); throw this.error; }
  }
  load() { this.scope.assertCurrent(); check(this.initialized); return copy(this.cache); }
  save(value: T) {
    this.scope.assertCurrent(); check(this.initialized); this.validate(value); const snapshot = copy(value);
    this.cache = snapshot; this.pending++; this.error = null; this.notify();
    void this.scope.run(() => this.db.transaction<void>("readwrite", tx => this.rows.replaceIn(tx, this.encode(snapshot)))).then(() => {
      this.pending--; this.phase = "hydrated"; this.notify();
    }, error => { this.pending--; this.phase = "error"; this.error = storageError(error, "transaction-failed"); this.notify(); });
  }
  getPersistenceState() { return { phase: this.phase, error: this.error }; }
  subscribe(listener: () => void) { this.scope.assertCurrent(); this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
  private notify() { for (const listener of [...this.listeners]) { try { listener(); } catch { /* Observer-owned failure. */ } } }
  flush() { return this.scope.flush(); }
  dispose() { this.stop?.(); this.listeners.clear(); this.scope.dispose(); }
}

export class IndexedDBAtlasMemoryRepository extends CachedLocalState<readonly AtlasMemoryItem[], AtlasMemoryItem> implements AsyncAtlasMemoryRepository {
  constructor(db: LocalWorkspaceDatabase) {
    const rows = new LocalOrderedCollection<AtlasMemoryItem>(db, "atlas-memory", validateMemory, id);
    super(db, rows, [], value => [...value], value => value, validateMemory);
  }
  clear() { this.save([]); }
}
const notificationDefault = (): NotificationPersistedState => ({ readIds: [], dismissedIds: [], preferences: { tasks: true, habits: true, planning: true, xp: true, atlas: true } });
export class IndexedDBNotificationStateRepository extends CachedLocalState<NotificationPersistedState, NotificationPersistedState> implements AsyncNotificationStateRepository {
  constructor(db: LocalWorkspaceDatabase) {
    const rows = new LocalOrderedCollection<NotificationPersistedState>(db, "notification-state", value => { collection(value, notificationValid, () => "current"); check(value.length <= 1); }, () => "current");
    super(db, rows, notificationDefault(), value => [value], value => value[0] ?? notificationDefault(), value => check(notificationValid(value)));
  }
  clear() { this.save(notificationDefault()); }
}
