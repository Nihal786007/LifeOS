/** Workspace identity is a storage scope, never evidence of authentication. */
export type WorkspaceIdentity =
  | Readonly<{ kind: "local"; workspaceId: string }>
  | Readonly<{ kind: "cloud"; userId: string }>;

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
function canonicalId(id: string): string {
  if (typeof id !== "string" || !UUID.test(id)) throw new Error("Invalid workspace identity");
  return id.toLowerCase();
}
export function localWorkspaceIdentity(workspaceId: string): WorkspaceIdentity {
  return Object.freeze({ kind: "local", workspaceId: canonicalId(workspaceId) });
}
export function cloudWorkspaceIdentity(userId: string): WorkspaceIdentity {
  return Object.freeze({ kind: "cloud", userId: canonicalId(userId) });
}
export function workspaceKey(identity: WorkspaceIdentity): string {
  if (!identity || typeof identity !== "object") throw new Error("Invalid workspace identity");
  if (identity.kind === "local" && Object.keys(identity).length === 2 && "workspaceId" in identity) {
    return `local:${canonicalId(identity.workspaceId)}`;
  }
  if (identity.kind === "cloud" && Object.keys(identity).length === 2 && "userId" in identity) {
    return `cloud:${canonicalId(identity.userId)}`;
  }
  throw new Error("Invalid workspace identity");
}
export function sameWorkspace(left: WorkspaceIdentity | null, right: WorkspaceIdentity | null): boolean {
  if (!left || !right) return false;
  try { return workspaceKey(left) === workspaceKey(right); } catch { return false; }
}
