import { ExecutionKernel } from "../../engines/ExecutionKernel.ts";
import { PlanningKernel } from "../../engines/PlanningKernel.ts";
import { ExecutionService } from "../../services/ExecutionService.ts";
import type { ExecutionState } from "../../services/ExecutionService";
import type { ExecutionRecord } from "../../shared/execution";
import type { LifeGoal, MonthlyTarget, WeeklyTarget, Task } from "../../shared/types";
import type { TaskExecutionAuthority, TaskExecutionBoundary, TaskExecutionCommand, TaskExecutionOutcome, TaskExecutionReceipt, TaskExecutionStatus } from "../tasks/taskExecutionBoundary";
import { workspaceKey } from "../../workspace/workspaceIdentity.ts";
import { LocalWorkspaceDatabase } from "./localWorkspaceDatabase.ts";
import { LocalOrderedCollection } from "./localRepositorySupport.ts";
import { check, copy, collection, taskValid, goalValid, monthValid, weekValid, executionValid, validId, recordObject, validatePlanning } from "./localRecordValidation.ts";
import { LocalStorageError } from "./localStorageError.ts";
import { LocalRevisions } from "./localRevisions.ts";
import type { ParentExecutionCommand, ParentExecutionOutcome, ParentExecutionReceipt } from "../tasks/taskExecutionBoundary";
import type { SnapshotAuthority } from "../revisionAuthority";
import type { LocalTransaction } from "./localWorkspaceDatabase";

const RECEIPTS = "task-execution-receipts";
const PARENT_RECEIPTS = "parent-execution-receipts";
const UUID = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/;
const id = (row: { id: number }) => String(row.id);
const parentActions = {
  goal: { complete: ExecutionService.completeLifeGoal.bind(ExecutionService),
    reopen: ExecutionService.uncompleteLifeGoal.bind(ExecutionService), delete: ExecutionService.deleteLifeGoal.bind(ExecutionService) },
  month: { complete: ExecutionService.completeMonthlyTarget.bind(ExecutionService),
    reopen: ExecutionService.uncompleteMonthlyTarget.bind(ExecutionService), delete: ExecutionService.deleteMonthlyTarget.bind(ExecutionService) },
  week: { complete: ExecutionService.completeWeeklyTarget.bind(ExecutionService),
    reopen: ExecutionService.uncompleteWeeklyTarget.bind(ExecutionService), delete: ExecutionService.deleteWeeklyTarget.bind(ExecutionService) },
};
const validCommand = (v: TaskExecutionCommand) => recordObject(v) && Object.keys(v).length === 3 && typeof v.operationId === "string" && UUID.test(v.operationId) && validId(v.taskId) && typeof v.completed === "boolean";

/** Atomic adapter, not a second execution engine. All rules remain in Service/Kernel.
 * Receipts record the same commit as the domain writes; there is no replay journal. */
export class LocalTaskExecution implements TaskExecutionBoundary {
  get owner() { return workspaceKey(this.db.identity); }
  private readonly db: LocalWorkspaceDatabase;
  private readonly drain: () => Promise<void>;
  private tail = Promise.resolve();
  private retired = false;
  private pending = 0;
  private unknownOperationId: string | null = null;
  private unknownParent = false;
  private status: TaskExecutionStatus = Object.freeze({ phase: "idle" });
  private readonly listeners = new Set<() => void>();
  constructor(db: LocalWorkspaceDatabase, drain: () => Promise<void>) { this.db = db; this.drain = drain; }
  getStatus = () => this.status;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private publish(phase: TaskExecutionStatus["phase"], operationId: string, parent = false) {
    if (this.retired) return;
    this.status = Object.freeze(parent ? { phase, operationId, parent: true as const } : { phase, operationId });
    for (const listener of this.listeners) { try { listener(); } catch { /* Observer cannot alter commit truth. */ } }
  }
  private authorize(command: TaskExecutionCommand, scope: TaskExecutionAuthority) {
    check(validCommand(command)); check(!this.retired && scope.key === this.owner); scope.assertCurrent();
  }
  private receipt(value: unknown, command: TaskExecutionCommand): TaskExecutionReceipt {
    check(recordObject(value) && Object.keys(value).length === 9 && value.version === 1 && value.owner === this.owner && value.operationId === command.operationId &&
      value.taskId === command.taskId && value.completed === command.completed && typeof value.changed === "boolean" &&
      Number.isSafeInteger(value.eventCount) && Number(value.eventCount) >= 0 && typeof value.xpDelta === "number" && Number.isFinite(value.xpDelta) &&
      value.xpDelta >= 0 && (value.changed ? Number(value.eventCount) > 0 : value.eventCount === 0 && value.xpDelta === 0) &&
      (value.completed || value.xpDelta === 0) && typeof value.committedAt === "string" && Number.isFinite(Date.parse(value.committedAt)));
    return copy(value) as unknown as TaskExecutionReceipt;
  }
  execute(command: TaskExecutionCommand, authority: TaskExecutionAuthority): Promise<TaskExecutionOutcome> {
    const input = copy(command);
    return this.run<TaskExecutionOutcome>(input?.operationId, () => this.authorize(input, authority), tx => {
        tx.get(RECEIPTS, input.operationId, existing => {
          this.authorize(input, authority);
          if (existing !== undefined) { tx.result({ status: "recovered", receipt: this.receipt(existing, input) }); return; }
          const tasks = new LocalOrderedCollection<Task>(this.db, "tasks", rows => collection(rows, taskValid, id), id);
          const goals = new LocalOrderedCollection<LifeGoal>(this.db, "life-goals", rows => collection(rows, goalValid, id), id);
          const months = new LocalOrderedCollection<MonthlyTarget>(this.db, "monthly-outcomes", rows => collection(rows, monthValid, id), id);
          const weeks = new LocalOrderedCollection<WeeklyTarget>(this.db, "weekly-focuses", rows => collection(rows, weekValid, id), id);
          const history = new LocalOrderedCollection<ExecutionRecord>(this.db, "execution-history", rows => collection(rows, executionValid, id, true));
          tasks.valuesIn(tx, taskRows => goals.valuesIn(tx, lifeGoals => months.valuesIn(tx, monthlyTargets => weeks.valuesIn(tx, weeklyTargets => history.valuesIn(tx, records => {
            this.authorize(input, authority);
            validatePlanning({ lifeGoals, monthlyOutcomes: monthlyTargets, weeklyFocuses: weeklyTargets });
            check(taskRows.every(task => task.weeklyTargetId === undefined || weeklyTargets.some(week => week.id === task.weeklyTargetId)));
            const task = taskRows.find(row => row.id === input.taskId); check(task);
            const previous: ExecutionState = { lifeGoals, monthlyTargets, weeklyTargets, tasks: taskRows };
            const changed = task.completed !== input.completed;
            if (!changed) {
              // Existing split/legacy states are not evidence of a completed command.
              // Never fabricate an award or silently "repair" deleted/missing History.
              check(!input.completed || records.some(row => row.type === "task_completed" && row.entityId === input.taskId));
              const derived = PlanningKernel.recalculateAll(previous);
              for (const name of ["lifeGoals", "monthlyTargets", "weeklyTargets"] as const) check(previous[name].every((row, index) => row.completed === derived[name][index].completed && row.progress === derived[name][index].progress));
            }
            const result = changed ? ExecutionKernel.prepare(input.completed
              ? ExecutionService.completeTask(previous, input.taskId) : ExecutionService.uncompleteTask(previous, input.taskId), previous, records) : { ...previous, executionRecords: [] };
            const receipt: TaskExecutionReceipt = { ...input, version: 1, owner: this.owner, changed, eventCount: result.executionRecords.length,
              xpDelta: result.executionRecords.reduce((sum, row) => sum + row.xpAwarded, 0), committedAt: new Date().toISOString() };
            if (changed) {
              new LocalRevisions<Task[]>(this.db, "tasks").writeIn(tx, undefined, () => {
                new LocalRevisions<Task[]>(this.db, "planning").writeIn(tx, undefined, () => {
                  new LocalRevisions<ExecutionRecord[]>(this.db, "history").writeIn(tx, undefined, () => {
                    this.authorize(input, authority);
                    tasks.replaceIn(tx, result.tasks); goals.replaceIn(tx, result.lifeGoals); months.replaceIn(tx, result.monthlyTargets); weeks.replaceIn(tx, result.weeklyTargets);
                    history.replaceIn(tx, [...result.executionRecords, ...records]);
                  }, true);
                }, true);
              }, true);
            }
            tx.add(RECEIPTS, input.operationId, receipt); tx.result({ status: "saved", receipt });
          })))));
        });
    });
  }

  private run<Result extends TaskExecutionOutcome | ParentExecutionOutcome>(
    operationId: string, authorize: () => void, work: (tx: LocalTransaction<Result>) => void, parent = false
  ): Promise<Result | Extract<TaskExecutionOutcome, { status: "failed" | "unknown" }>> {
    let dispatched = false;
    try { authorize(); } catch { return Promise.resolve({ status: "failed", operationId, reason: "scope-or-command-invalid" }); }
    if (this.unknownOperationId) return Promise.resolve({ status: "failed", operationId, reason: "reconciliation-required" });
    this.pending++;
    this.publish("saving", operationId, parent);
    const operation = this.tail.then(async () => {
      if (this.unknownOperationId) return { status: "failed", operationId, reason: "reconciliation-required" } as const;
      authorize();
      this.publish("saving", operationId, parent);
      await this.drain();
      authorize();
      return this.db.transaction<Result>("readwrite", tx => {
        dispatched = true;
        authorize();
        work(tx);
      });
    }).catch((error: unknown): Extract<TaskExecutionOutcome, { status: "failed" | "unknown" }> => !dispatched || error instanceof LocalStorageError
      ? { status: "failed", operationId, reason: error instanceof LocalStorageError ? error.code : "pre-dispatch-failed" }
      : { status: "unknown", operationId });
    this.tail = operation.then(outcome => {
      this.pending--;
      if (outcome.status === "unknown") {
        this.unknownOperationId = operationId;
        this.unknownParent = parent;
      }
      if (this.unknownOperationId) this.publish("unknown", this.unknownOperationId, this.unknownParent);
      else this.publish(this.pending ? "saving" : outcome.status, operationId, parent);
    });
    return operation;
  }

  private authorizeParent(command: ParentExecutionCommand, authority: TaskExecutionAuthority) {
    check(recordObject(command) && UUID.test(command.operationId) && validId(command.id) &&
      Object.hasOwn(parentActions, command.parent) && Object.hasOwn(parentActions[command.parent], command.action));
    if (this.retired || authority.key !== this.owner) throw new LocalStorageError("authority-mismatch");
    authority.assertCurrent();
    for (const [expected, domain] of [[command.tasks, "tasks"], [command.planning, "planning"]] as const) {
      if (expected?.owner !== this.owner || expected.domain !== domain || expected.version !== 1 ||
          !validId(expected.revision)) throw new LocalStorageError("authority-mismatch");
    }
  }

  private matchRevision(expected: SnapshotAuthority, actual: SnapshotAuthority) {
    if (expected.version !== actual.version || expected.owner !== actual.owner || expected.domain !== actual.domain ||
        expected.revision !== actual.revision) throw new LocalStorageError("revision-conflict");
  }

  private parentReceipt(value: unknown, input: ParentExecutionCommand): ParentExecutionReceipt {
    const row = value as ParentExecutionReceipt;
    check(row?.version === 1 && row.owner === this.owner && row.operationId === input.operationId &&
      row.parent === input.parent && row.id === input.id && row.action === input.action &&
      typeof row.changed === "boolean" && validId(row.eventCount) &&
      typeof row.xpDelta === "number" && Number.isFinite(row.xpDelta) && row.xpDelta >= 0 &&
      (row.changed ? row.eventCount > 0 : row.eventCount === 0 && row.xpDelta === 0) &&
      Number.isFinite(Date.parse(row.committedAt)));
    this.matchRevision(input.tasks, row.tasks);
    this.matchRevision(input.planning, row.planning);
    return row;
  }

  executeParent(command: ParentExecutionCommand, authority: TaskExecutionAuthority): Promise<ParentExecutionOutcome> {
    const input = copy(command);
    const authorize = () => this.authorizeParent(input, authority);
    return this.run<ParentExecutionOutcome>(input?.operationId, authorize, tx => {
      const taskRevision = new LocalRevisions<Task[]>(this.db, "tasks");
      const planningRevision = new LocalRevisions<ExecutionState>(this.db, "planning");
      const historyRevision = new LocalRevisions<ExecutionRecord[]>(this.db, "history");
      tx.get(PARENT_RECEIPTS, input.operationId, existing => {
        authorize();
        if (existing !== undefined) {
          tx.result({ status: "recovered", receipt: this.parentReceipt(existing, input) });
          return;
        }
        taskRevision.readIn(tx, currentTasks => planningRevision.readIn(tx, currentPlanning => {
          this.matchRevision(input.tasks, currentTasks);
          this.matchRevision(input.planning, currentPlanning);
          const tasks = new LocalOrderedCollection<Task>(this.db, "tasks", rows => collection(rows, taskValid, id), id);
          const goals = new LocalOrderedCollection<LifeGoal>(this.db, "life-goals", rows => collection(rows, goalValid, id), id);
          const months = new LocalOrderedCollection<MonthlyTarget>(this.db, "monthly-outcomes", rows => collection(rows, monthValid, id), id);
          const weeks = new LocalOrderedCollection<WeeklyTarget>(this.db, "weekly-focuses", rows => collection(rows, weekValid, id), id);
          const history = new LocalOrderedCollection<ExecutionRecord>(this.db, "execution-history", rows => collection(rows, executionValid, id, true));
          tasks.valuesIn(tx, taskRows => goals.valuesIn(tx, lifeGoals => months.valuesIn(tx, monthlyTargets =>
            weeks.valuesIn(tx, weeklyTargets => history.valuesIn(tx, records => {
              authorize();
              const previous = { tasks: taskRows, lifeGoals, monthlyTargets, weeklyTargets };
              validatePlanning({ lifeGoals, monthlyOutcomes: monthlyTargets, weeklyFocuses: weeklyTargets });
              check(taskRows.every(task => task.weeklyTargetId === undefined || weeklyTargets.some(week => week.id === task.weeklyTargetId)));
              const targets = input.parent === "goal" ? lifeGoals : input.parent === "month" ? monthlyTargets : weeklyTargets;
              check(targets.some(target => target.id === input.id));
              const raw = parentActions[input.parent][input.action](previous, input.id);
              const result = ExecutionKernel.prepare(raw, previous, records);
              const finish = () => {
                authorize();
                const receipt: ParentExecutionReceipt = { ...input, version: 1, owner: this.owner,
                  changed: result.executionRecords.length > 0, eventCount: result.executionRecords.length,
                  xpDelta: result.executionRecords.reduce((sum, row) => sum + row.xpAwarded, 0), committedAt: new Date().toISOString() };
                tx.add(PARENT_RECEIPTS, input.operationId, receipt);
                tx.result({ status: "saved", receipt });
              };
              if (result.executionRecords.length === 0) { finish(); return; }
              validatePlanning({ lifeGoals: result.lifeGoals, monthlyOutcomes: result.monthlyTargets, weeklyFocuses: result.weeklyTargets });
              check(result.tasks.every(task => task.weeklyTargetId === undefined || result.weeklyTargets.some(week => week.id === task.weeklyTargetId)));
              taskRevision.writeIn(tx, input.tasks, () => planningRevision.writeIn(tx, input.planning, () =>
                historyRevision.writeIn(tx, undefined, () => {
                  finish();
                  tasks.replaceIn(tx, result.tasks);
                  goals.replaceIn(tx, result.lifeGoals);
                  months.replaceIn(tx, result.monthlyTargets);
                  weeks.replaceIn(tx, result.weeklyTargets);
                  history.replaceIn(tx, [...result.executionRecords, ...records]);
                }, true)));
            })))));
        }));
      });
    }, true);
  }

  async reconcileParent(command: ParentExecutionCommand, authority: TaskExecutionAuthority) {
    const input = copy(command);
    this.authorizeParent(input, authority);
    await this.tail;
    this.authorizeParent(input, authority);
    const result = await this.db.transaction<ParentExecutionOutcome | { status: "not-recorded" }>("readonly", tx =>
      tx.get(PARENT_RECEIPTS, input.operationId, value => {
        this.authorizeParent(input, authority);
        tx.result(value === undefined ? { status: "not-recorded" } : { status: "recovered", receipt: this.parentReceipt(value, input) });
      }));
    this.authorizeParent(input, authority);
    if (this.unknownParent && this.unknownOperationId === input.operationId) this.unknownOperationId = null;
    if (!this.unknownOperationId) this.publish(result.status === "recovered" ? "recovered" : "failed", input.operationId, true);
    return result;
  }
  async reconcile(command: TaskExecutionCommand, authority: TaskExecutionAuthority) {
    const input = copy(command); this.authorize(input, authority);
    await this.tail; this.authorize(input, authority);
    const result = await this.db.transaction<TaskExecutionOutcome | { status: "not-recorded" }>("readonly", tx => tx.get(RECEIPTS, input.operationId, value => {
      this.authorize(input, authority); tx.result(value === undefined ? { status: "not-recorded" } : { status: "recovered", receipt: this.receipt(value, input) });
    }));
    // Retirement after commit/read does not redirect or publish into another workspace.
    authority.assertCurrent();
    if (!this.unknownParent && this.unknownOperationId === input.operationId) this.unknownOperationId = null;
    if (!this.unknownOperationId) this.publish(result.status === "recovered" ? "recovered" : "failed", input.operationId);
    return result;
  }
  async settle() { await this.tail; }
  dispose() { this.retired = true; this.listeners.clear(); }
}
