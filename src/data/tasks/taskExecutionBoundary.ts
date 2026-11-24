/** Optional trusted local capability. Never a proof of authentication/cloud sync. */
import type { SnapshotAuthority } from "../revisionAuthority";

export interface TaskExecutionCommand { operationId: string; taskId: number; completed: boolean }
export interface TaskExecutionAuthority { readonly key: string; assertCurrent(): void }
export interface TaskExecutionReceipt extends TaskExecutionCommand {
  version: 1; owner: string; changed: boolean; eventCount: number; xpDelta: number; committedAt: string;
}
export type TaskExecutionOutcome =
  | { status: "saved" | "recovered"; receipt: TaskExecutionReceipt }
  | { status: "failed"; operationId: string; reason: string }
  | { status: "unknown"; operationId: string };
export interface ParentExecutionCommand {
  operationId: string;
  parent: "goal" | "month" | "week";
  id: number;
  action: "complete" | "reopen" | "delete";
  tasks: SnapshotAuthority;
  planning: SnapshotAuthority;
}
export interface ParentExecutionReceipt extends ParentExecutionCommand {
  version: 1; owner: string; changed: boolean; eventCount: number; xpDelta: number; committedAt: string;
}
export type ParentExecutionOutcome =
  | { status: "saved" | "recovered"; receipt: ParentExecutionReceipt }
  | Extract<TaskExecutionOutcome, { status: "failed" | "unknown" }>;
export type TaskExecutionStatus = { phase: "idle" | "saving" | "saved" | "recovered" | "failed" | "unknown"; operationId?: string; parent?: true };
export interface TaskExecutionBoundary {
  readonly owner: string;
  execute(command: TaskExecutionCommand, authority: TaskExecutionAuthority): Promise<TaskExecutionOutcome>;
  reconcile(command: TaskExecutionCommand, authority: TaskExecutionAuthority): Promise<TaskExecutionOutcome | { status: "not-recorded" }>;
  executeParent?(command: ParentExecutionCommand, authority: TaskExecutionAuthority): Promise<ParentExecutionOutcome>;
  reconcileParent?(command: ParentExecutionCommand, authority: TaskExecutionAuthority): Promise<ParentExecutionOutcome | { status: "not-recorded" }>;
  getStatus(): TaskExecutionStatus;
  subscribe(listener: () => void): () => void;
  /** Completion barrier only; inspect execute/status for the operation's result. */
  settle(): Promise<void>;
}
