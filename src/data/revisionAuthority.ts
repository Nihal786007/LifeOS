/** Local optimistic concurrency metadata, never authentication or a cloud token. */
export type RevisionDomain = "tasks" | "planning" | "history" | "habits";
export interface SnapshotAuthority { readonly version: 1; readonly owner: string; readonly domain: RevisionDomain; readonly revision: number }
export interface SnapshotRevisionAccess<T> { authorityOf(snapshot: T): SnapshotAuthority | undefined }
export function isRevisionConflict(error: unknown): boolean {
  return !!error && typeof error === "object" && "code" in error &&
    (error.code === "revision-conflict" || error.code === "authority-mismatch");
}
