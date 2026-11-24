/** Optional trusted local capability. Never a proof of authentication/cloud sync. */
export interface TaskExecutionCommand { operationId: string; taskId: number; completed: boolean }
export interface TaskExecutionAuthority { readonly key: string; assertCurrent(): void }
export interface TaskExecutionReceipt extends TaskExecutionCommand {
  version: 1; owner: string; changed: boolean; eventCount: number; xpDelta: number; committedAt: string;
}
export type TaskExecutionOutcome =
  | { status: "saved" | "recovered"; receipt: TaskExecutionReceipt }
  | { status: "failed"; operationId: string; reason: string }
  | { status: "unknown"; operationId: string };
export type TaskExecutionStatus = { phase: "idle" | "saving" | "saved" | "recovered" | "failed" | "unknown"; operationId?: string };
export interface TaskExecutionBoundary {
  readonly owner: string;
  execute(command: TaskExecutionCommand, authority: TaskExecutionAuthority): Promise<TaskExecutionOutcome>;
  reconcile(command: TaskExecutionCommand, authority: TaskExecutionAuthority): Promise<TaskExecutionOutcome | { status: "not-recorded" }>;
  getStatus(): TaskExecutionStatus;
  subscribe(listener: () => void): () => void;
  /** Completion barrier only; inspect execute/status for the operation's result. */
  settle(): Promise<void>;
}
