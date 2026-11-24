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

const RECEIPTS = "task-execution-receipts";
const UUID = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/;
const id = (row: { id: number }) => String(row.id);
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
  private status: TaskExecutionStatus = Object.freeze({ phase: "idle" });
  private readonly listeners = new Set<() => void>();
  constructor(db: LocalWorkspaceDatabase, drain: () => Promise<void>) { this.db = db; this.drain = drain; }
  getStatus = () => this.status;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private publish(phase: TaskExecutionStatus["phase"], operationId: string) {
    if (this.retired) return;
    this.status = Object.freeze({ phase, operationId });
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
    const input = copy(command); let dispatched = false;
    try { this.authorize(input, authority); } catch { return Promise.resolve({ status: "failed", operationId: input?.operationId, reason: "scope-or-command-invalid" }); }
    if (this.unknownOperationId) return Promise.resolve({ status: "failed", operationId: input.operationId, reason: "reconciliation-required" });
    this.pending++; this.publish("saving", input.operationId);
    const operation = this.tail.then(async (): Promise<TaskExecutionOutcome> => {
      if (this.unknownOperationId) return { status: "failed", operationId: input.operationId, reason: "reconciliation-required" };
      this.authorize(input, authority); this.publish("saving", input.operationId);
      await this.drain(); this.authorize(input, authority);
      return this.db.transaction<TaskExecutionOutcome>("readwrite", tx => {
        dispatched = true; this.authorize(input, authority);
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
    }).catch((error: unknown): TaskExecutionOutcome => !dispatched || error instanceof LocalStorageError
      ? { status: "failed", operationId: input.operationId, reason: error instanceof LocalStorageError ? error.code : "pre-dispatch-failed" }
      : { status: "unknown", operationId: input.operationId });
    this.tail = operation.then(outcome => {
      this.pending--; if (outcome.status === "unknown") this.unknownOperationId = input.operationId;
      if (this.unknownOperationId) this.publish("unknown", this.unknownOperationId);
      else this.publish(this.pending ? "saving" : outcome.status, input.operationId);
    });
    return operation;
  }
  async reconcile(command: TaskExecutionCommand, authority: TaskExecutionAuthority) {
    const input = copy(command); this.authorize(input, authority);
    await this.tail; this.authorize(input, authority);
    const result = await this.db.transaction<TaskExecutionOutcome | { status: "not-recorded" }>("readonly", tx => tx.get(RECEIPTS, input.operationId, value => {
      this.authorize(input, authority); tx.result(value === undefined ? { status: "not-recorded" } : { status: "recovered", receipt: this.receipt(value, input) });
    }));
    // Retirement after commit/read does not redirect or publish into another workspace.
    authority.assertCurrent();
    if (this.unknownOperationId === input.operationId) this.unknownOperationId = null;
    if (!this.unknownOperationId) this.publish(result.status === "recovered" ? "recovered" : "failed", input.operationId);
    return result;
  }
  async settle() { await this.tail; }
  dispose() { this.retired = true; this.listeners.clear(); }
}
