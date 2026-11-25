import type { Task, TaskPriority, LifeGoal, MonthlyTarget, WeeklyTarget, UserProfile } from "../../shared/types";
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
import type { SnapshotAuthority } from "../revisionAuthority";
import { LocalRevisions } from "./localRevisions.ts";
import type { Revisioned } from "./localRevisions";
import { HabitExecutionEngine } from "../../engines/HabitExecutionEngine.ts";
import type { LocalHabitCommand } from "../habits/asyncHabitRepository";
import type { TaskExecutionAuthority } from "../tasks/taskExecutionBoundary";
import { workspaceKey } from "../../workspace/workspaceIdentity.ts";

const id = (row: { id: number | string }) => String(row.id);
const goals = (db: LocalWorkspaceDatabase) => new LocalOrderedCollection<LifeGoal>(db, "life-goals", rows => collection(rows, goalValid, id), id);
const months = (db: LocalWorkspaceDatabase) => new LocalOrderedCollection<MonthlyTarget>(db, "monthly-outcomes", rows => collection(rows, monthValid, id), id);
const weeks = (db: LocalWorkspaceDatabase) => new LocalOrderedCollection<WeeklyTarget>(db, "weekly-focuses", rows => collection(rows, weekValid, id), id);

export class IndexedDBTaskRepository implements AsyncTaskRepository {
  readonly revision: LocalRevisions<Task[]>;
  readonly execution?: TaskExecutionBoundary;
  private readonly db: LocalWorkspaceDatabase;
  private readonly rows; readonly scope;
  constructor(db: LocalWorkspaceDatabase, execution?: TaskExecutionBoundary) {
    this.execution = execution;
    this.db = db;
    this.revision = new LocalRevisions(db, "tasks");
    this.rows = new LocalOrderedCollection<Task>(db, "tasks", rows => collection(rows, taskValid, id), id);
    this.scope = new LocalRepositoryScope(db, ["tasks", "weekly-focuses"]);
  }
  private read() { return this.db.transaction<Revisioned<Task[]>>("readonly", tx => this.revision.readIn(tx, authority => this.rows.valuesIn(tx, rows => weeks(this.db).valuesIn(tx, parents => {
    check(rows.every(row => row.weeklyTargetId === undefined || parents.some(parent => parent.id === row.weeklyTargetId))); tx.result({ data: rows, authority });
  })))); }
  initialize(onPhase?: (phase: "opening" | "migration") => void) { onPhase?.("opening"); return this.readCurrent(); }
  async readCurrent() { await this.execution?.settle(); return this.revision.remember(await this.scope.read(() => this.read())); }
  async waitForPersistence() {
    await this.execution?.settle();
    const phase = this.execution?.getStatus().phase;
    if (phase === "failed" || phase === "unknown") throw new LocalStorageError("transaction-failed");
    await this.scope.flush();
  }
  async replace(rows: Task[], expected?: SnapshotAuthority) {
    const snapshot = copy(rows), authority = copy(expected); collection(snapshot, taskValid, id);
    const committed = await this.scope.run(() => this.db.transaction<SnapshotAuthority>("readwrite", tx => weeks(this.db).valuesIn(tx, parents => {
      check(snapshot.every(row => row.weeklyTargetId === undefined || parents.some(parent => parent.id === row.weeklyTargetId)));
      this.revision.writeIn(tx, authority, next => { this.rows.replaceIn(tx, snapshot); tx.result(next); });
    })));
    this.revision.rememberUnchanged(rows, snapshot, committed);
  }
  /** Compare-and-set one canonical priority using the revision actually previewed. */
  async updatePriority(command: { taskId: number; before: TaskPriority; after: TaskPriority; expected: SnapshotAuthority },
    authority: TaskExecutionAuthority): Promise<boolean> {
    const input = copy(command);
    const authorize = () => {
      if (authority.key !== workspaceKey(this.db.identity) || input.expected.owner !== authority.key) {
        throw new LocalStorageError("authority-mismatch");
      }
      authority.assertCurrent();
    };
    authorize();
    check(validId(input.taskId) && input.taskId > 0 && input.before !== input.after &&
      [input.before, input.after].every(value => value === "low" || value === "medium" || value === "high"));
    await this.execution?.settle();
    const phase = this.execution?.getStatus().phase;
    if (phase === "failed" || phase === "unknown") throw new LocalStorageError("transaction-failed");
    try {
      return await this.scope.run(() => this.db.transaction<boolean>("readwrite", tx => this.rows.readIn(tx, rows => {
        authorize();
        const row = rows.find(item => item.record.id === input.taskId);
        if (!row || row.record.completed || row.record.priority !== input.before) { tx.result(false); return; }
        this.revision.writeIn(tx, input.expected, () => {
          authorize();
          const task = { ...row.record, priority: input.after };
          check(taskValid(task));
          this.rows.putIn(tx, row.key, task, row.order);
          tx.result(true);
        });
      })));
    } catch (error) {
      if (error instanceof LocalStorageError && (error.code === "revision-conflict" || error.code === "authority-mismatch")) {
        this.scope.acknowledgeRevisionConflict();
        return false;
      }
      throw error;
    }
  }
  subscribe(listener: (event: TaskRepositoryEvent) => void) { return this.scope.watch(() => this.read(), value => listener({ type: "tasks", tasks: this.revision.remember(value) }), error => listener({ type: "error", error })); }
  dispose() { this.scope.dispose(); }
}

export class IndexedDBPlanningRepository implements AsyncPlanningRepository {
  readonly revision: LocalRevisions<PlanningRepositoryState>;
  private readonly db: LocalWorkspaceDatabase;
  readonly scope;
  constructor(db: LocalWorkspaceDatabase) { this.db = db; this.revision = new LocalRevisions(db, "planning"); this.scope = new LocalRepositoryScope(db, ["life-goals", "monthly-outcomes", "weekly-focuses"]); }
  private read() { return this.db.transaction<Revisioned<PlanningRepositoryState>>("readonly", tx => this.revision.readIn(tx, authority => goals(this.db).valuesIn(tx, lifeGoals => months(this.db).valuesIn(tx, monthlyOutcomes => weeks(this.db).valuesIn(tx, weeklyFocuses => {
    const state = { lifeGoals, monthlyOutcomes, weeklyFocuses }; validatePlanning(state); tx.result({ data: state, authority });
  }))))); }
  async initialize(onPhase?: (phase: "opening" | "migration") => void) { onPhase?.("opening"); return this.revision.remember(await this.scope.read(() => this.read())); }
  async replace(state: PlanningRepositoryState, expected?: SnapshotAuthority, taskDependency?: SnapshotAuthority) {
    const snapshot = copy(state), authority = copy(expected); validatePlanning(snapshot);
    const dependency = copy(taskDependency);
    const committed = await this.scope.run(() => this.db.transaction<SnapshotAuthority>("readwrite", tx => {
      const replace = () => this.revision.writeIn(tx, authority, next => {
        goals(this.db).replaceIn(tx, snapshot.lifeGoals);
        months(this.db).replaceIn(tx, snapshot.monthlyOutcomes);
        weeks(this.db).replaceIn(tx, snapshot.weeklyFocuses);
        tx.result(next);
      });
      if (!dependency) { replace(); return; }
      new LocalRevisions<Task[]>(this.db, "tasks").readIn(tx, actual => {
        if (dependency.owner !== actual.owner || dependency.version !== actual.version || dependency.domain !== actual.domain) {
          throw new LocalStorageError("authority-mismatch");
        }
        if (dependency.revision !== actual.revision) throw new LocalStorageError("revision-conflict");
        replace();
      });
    }));
    this.revision.rememberUnchanged(state, snapshot, committed);
  }
  subscribe(listener: (event: PlanningRepositoryEvent) => void) { return this.scope.watch(() => this.read(), value => listener({ type: "planning", state: this.revision.remember(value) }), error => listener({ type: "error", error })); }
  dispose() { this.scope.dispose(); }
}

export class IndexedDBHabitRepository implements AsyncHabitRepository {
  readonly revision: LocalRevisions<HabitState>;
  private readonly db: LocalWorkspaceDatabase;
  readonly scope; private readonly habits; private readonly completions;
  constructor(db: LocalWorkspaceDatabase) {
    this.db = db;
    this.revision = new LocalRevisions(db, "habits");
    this.habits = new LocalOrderedCollection<HabitDefinition>(db, "habit-definitions", rows => collection(rows, habitValid, id), id);
    this.completions = new LocalOrderedCollection<HabitCompletion>(db, "habit-completions", rows => collection(rows, completionValid, id), id);
    this.scope = new LocalRepositoryScope(db, ["habit-definitions", "habit-completions"]);
  }
  private read() { return this.db.transaction<Revisioned<HabitState>>("readonly", tx => this.revision.readIn(tx, authority =>
    this.habits.valuesIn(tx, habits => this.completions.valuesIn(tx, completions => {
      const data = { habits, completions };
      validateHabits(data);
      tx.result({ data, authority });
    })))); }
  async initialize(onPhase?: (phase: "opening" | "migration") => void) {
    onPhase?.("opening");
    return this.revision.remember(await this.scope.read(() => this.read()));
  }
  async replace(state: HabitState, expected?: SnapshotAuthority) {
    const snapshot = copy(state), authority = copy(expected);
    validateHabits(snapshot);
    const committed = await this.scope.run(() => this.db.transaction<SnapshotAuthority>("readwrite", tx =>
      this.revision.writeIn(tx, authority, next => {
        this.habits.replaceIn(tx, snapshot.habits);
        this.completions.replaceIn(tx, snapshot.completions);
        tx.result(next);
      })));
    this.revision.rememberUnchanged(state, snapshot, committed);
  }
  async executeLocal(command: LocalHabitCommand, expected: SnapshotAuthority, authority: TaskExecutionAuthority) {
    const input = copy(command), revision = copy(expected);
    check(validId(input.habitId) && typeof input.completed === "boolean" &&
      typeof input.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.date));
    const authorize = () => {
      if (authority.key !== workspaceKey(this.db.identity)) throw new LocalStorageError("authority-mismatch");
      authority.assertCurrent();
    };
    authorize();
    const history = new LocalOrderedCollection<ExecutionRecord>(this.db, "execution-history",
      rows => collection(rows, executionValid, id, true));
    const historyRevision = new LocalRevisions<ExecutionRecord[]>(this.db, "history");
    return this.scope.run(() => this.db.transaction<"saved" | "unchanged">("readwrite", tx =>
      this.revision.readIn(tx, current => {
        authorize();
        if (!revision || revision.version !== 1 || revision.owner !== current.owner || revision.domain !== current.domain) {
          throw new LocalStorageError("authority-mismatch");
        }
        if (revision.revision !== current.revision) throw new LocalStorageError("revision-conflict");
        this.habits.valuesIn(tx, habits => this.completions.valuesIn(tx, completions => history.valuesIn(tx, records => {
          authorize();
          const state = { habits, completions };
          validateHabits(state);
          const now = new Date();
          const nextId = (rows: { id: number }[]) => rows.reduce((next, row) => Math.max(next, row.id + 1), now.getTime());
          const executionRecordId = nextId(records);
          const result = input.completed
            ? HabitExecutionEngine.completeHabit(state, { ...input, completionId: nextId(completions), executionRecordId, completedAt: now.toISOString() })
            : HabitExecutionEngine.uncompleteHabit(state, { ...input, executionRecordId, createdAt: now.toISOString() });
          if (result.executionRecords.length === 0) {
            tx.result("unchanged");
            return;
          }
          validateHabits(result.habitState);
          this.revision.writeIn(tx, revision, () => historyRevision.writeIn(tx, undefined, () => {
            authorize();
            this.completions.replaceIn(tx, result.habitState.completions);
            history.replaceIn(tx, [...result.executionRecords, ...records]);
            tx.result("saved");
          }, true));
        })));
      })));
  }
  subscribe(listener: (event: HabitRepositoryEvent) => void) {
    return this.scope.watch(() => this.read(), snapshot => listener({ type: "habits", state: this.revision.remember(snapshot) }),
      error => listener({ type: "error", error }));
  }
  dispose() { this.scope.dispose(); }
}

export class IndexedDBExecutionHistoryRepository implements AsyncExecutionHistoryRepository {
  readonly revision: LocalRevisions<ExecutionRecord[]>;
  private readonly db: LocalWorkspaceDatabase;
  readonly scope; private readonly rows;
  constructor(db: LocalWorkspaceDatabase) {
    this.db = db;
    this.revision = new LocalRevisions(db, "history");
    // Canonical execution IDs deliberately need not be unique; physical occurrences are separate.
    this.rows = new LocalOrderedCollection<ExecutionRecord>(db, "execution-history", rows => collection(rows, executionValid, id, true));
    this.scope = new LocalRepositoryScope(db, ["execution-history"]);
  }
  initialize(onPhase?: (phase: "opening" | "migration") => void) { onPhase?.("opening"); return this.readCurrent(); }
  private read() { return this.db.transaction<Revisioned<ExecutionRecord[]>>("readonly", tx => this.revision.readIn(tx, authority => this.rows.valuesIn(tx, data => tx.result({ data, authority })))); }
  async readCurrent() { return this.revision.remember(await this.scope.read(() => this.read())); }
  waitForPersistence() { return this.scope.flush(); }
  async replace(records: ExecutionRecord[], expected?: SnapshotAuthority) {
    const snapshot = copy(records), authority = copy(expected); collection(snapshot, executionValid, id, true);
    return this.revision.remember(await this.scope.run(() => this.db.transaction<Revisioned<ExecutionRecord[]>>("readwrite", tx => this.revision.writeIn(tx, authority, next => this.rows.replaceIn(tx, snapshot, () => tx.result({ data: snapshot, authority: next }))))));
  }
  async append(records: ExecutionRecord[], expected?: SnapshotAuthority) {
    const snapshot = copy(records), authority = copy(expected); collection(snapshot, executionValid, id, true);
    return this.revision.remember(await this.scope.run(() => this.db.transaction<Revisioned<ExecutionRecord[]>>("readwrite", tx => this.revision.writeIn(tx, authority, nextAuthority => this.rows.readIn(tx, existing => {
      check(existing.every(row => /^h:\d+$/.test(row.key) && Number.isSafeInteger(Number(row.key.slice(2)))));
      const next = existing.reduce((max, row) => Math.max(max, Number(row.key.slice(2))), -1) + 1;
      check(Number.isSafeInteger(next + snapshot.length));
      existing.forEach((row, index) => this.rows.putIn(tx, row.key, row.record, index + snapshot.length));
      snapshot.forEach((row, index) => this.rows.putIn(tx, `h:${next + index}`, row, index, true));
      tx.result({ data: [...snapshot, ...existing.map(row => row.record)], authority: nextAuthority });
    }), true))));
  }
  async remove(recordId: number, expected?: SnapshotAuthority) {
    check(validId(recordId));
    const authority = copy(expected);
    return this.revision.remember(await this.scope.run(() => this.db.transaction<Revisioned<ExecutionRecord[]>>("readwrite", tx => this.revision.writeIn(tx, authority, nextAuthority => this.rows.readIn(tx, existing => {
      for (const row of existing) if (row.record.id === recordId) tx.remove(this.rows.name, row.key);
      tx.result({ data: existing.filter(row => row.record.id !== recordId).map(row => row.record), authority: nextAuthority });
    })))));
  }
  async clear(expected?: SnapshotAuthority) { await this.replace([], expected); }
  subscribe(listener: (event: ExecutionHistoryRepositoryEvent) => void) { return this.scope.watch(() => this.read(), value => listener({ type: "history", records: this.revision.remember(value) }), error => listener({ type: "error", error })); }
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
