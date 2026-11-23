import assert from "node:assert/strict";
import test from "node:test";
import { cloudWorkspaceIdentity, localWorkspaceIdentity, sameWorkspace, workspaceKey } from "../../src/workspace/workspaceIdentity.ts";
import type { WorkspaceIdentity } from "../../src/workspace/workspaceIdentity.ts";

const id = "00000000-0000-4000-8000-00000000000a";
test("local and cloud identities with identical UUIDs never share a namespace", () => {
  assert.equal(workspaceKey(localWorkspaceIdentity(id)), `local:${id}`);
  assert.equal(workspaceKey(cloudWorkspaceIdentity(id)), `cloud:${id}`);
  assert.equal(sameWorkspace(localWorkspaceIdentity(id), cloudWorkspaceIdentity(id)), false);
});
test("identity factories canonicalize case and freeze caller-independent values", () => {
  const local = localWorkspaceIdentity(id.toUpperCase());
  assert.equal(sameWorkspace(local, localWorkspaceIdentity(id)), true);
  assert.ok(Object.isFrozen(local));
  assert.ok(Object.isFrozen(cloudWorkspaceIdentity(id)));
});
for (const invalid of ["", " ", ` ${id}`, `${id} `, "../cloud", "account-a", "local:account-a"]) {
  test(`invalid identity is rejected: ${JSON.stringify(invalid)}`, () => {
    assert.throws(() => localWorkspaceIdentity(invalid), /Invalid workspace identity/);
    assert.throws(() => cloudWorkspaceIdentity(invalid), /Invalid workspace identity/);
  });
}
test("unknown, missing, mixed and extra identity fields fail closed", () => {
  for (const value of [null, {}, { kind: "unknown", userId: id }, { kind: "local", userId: id },
    { kind: "cloud", workspaceId: id }, { kind: "local", workspaceId: id, userId: id }]) {
    assert.throws(() => workspaceKey(value as WorkspaceIdentity), /Invalid workspace identity/);
    assert.equal(sameWorkspace(value as WorkspaceIdentity, localWorkspaceIdentity(id)), false);
  }
});
test("different owners and absent identities never compare equal", () => {
  assert.equal(sameWorkspace(null, null), false);
  assert.equal(sameWorkspace(localWorkspaceIdentity(id), localWorkspaceIdentity(id.replace(/a$/, "b"))), false);
  assert.equal(sameWorkspace(cloudWorkspaceIdentity(id), cloudWorkspaceIdentity(id.replace(/a$/, "b"))), false);
});
