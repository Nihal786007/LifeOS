import { createContext, useContext } from "react";
import type { WorkspaceIdentity } from "./workspaceIdentity";

export interface WorkspaceScope {
  readonly identity: WorkspaceIdentity;
  readonly key: string;
  isCurrent(): boolean;
  assertCurrent(): void;
}
export const WorkspaceContext = createContext<WorkspaceScope | null>(null);
export function useWorkspace(): WorkspaceScope {
  const scope = useContext(WorkspaceContext);
  if (!scope) throw new Error("A canonical workspace is required");
  return scope;
}
/** Legacy demo/test compositions have no workspace yet. They gain no cloud authority. */
export function useOptionalWorkspace(): WorkspaceScope | null {
  return useContext(WorkspaceContext);
}
/** Reject retained mutations before they can reach the shared History ledger. */
export function guardWorkspaceCallbacks<T extends object>(scope: WorkspaceScope | null, value: T): T {
  if (!scope) return value;
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key,
    typeof entry === "function" ? (...args: unknown[]) => {
      scope.assertCurrent();
      return entry(...args);
    } : entry,
  ])) as T;
}
