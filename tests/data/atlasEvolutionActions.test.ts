import test from "node:test";
import assert from "node:assert/strict";
import { localPriorityExecutor, prepareLocalPriority, priorityApproval, priorityReferences, PRIORITY_REVIEW_MS } from "../../src/atlas/prime/localPriorityAction.ts";
import { createAtlasActionProposal, createAtlasProposalFingerprint } from "../../src/atlas/actions/proposal.ts";
import { readTaskPriorityReceipt } from "../../src/atlas/actions/mutationReceipt.ts";
import type { AtlasActionApproval } from "../../src/atlas/actions/types";
import { localAtlasPlanningRepository } from "../../src/data/local/localAtlasPlanningRepository.ts";
import { exportWorkspaceArchive } from "../../src/data/recovery/workspaceArchive.ts";
import { restoreWorkspaceCandidate } from "../../src/data/recovery/restoreWorkspaceCandidate.ts";
import { clock, day, planning } from "../atlas/atlasPrimeFixtures.ts";
import { executionFixture } from "./localExecutionFixtures.ts";
import { localB } from "./localIndexedDBFixtures.ts";

const now = 1_800_000_000_000;
const stamp = new Date(now).toISOString();

async function fixture(t: Parameters<typeof executionFixture>[0]) {
  const f = executionFixture(t), ws = f.make(), scope = f.authority();
  await f.seed(ws);
  const repo = ws.taskRepository, rows = await repo.readCurrent();
  const task = rows.find(item => !item.completed)!;
  const next = task.priority === "high" ? "low" as const : "high" as const;
  const preview = (await prepareLocalPriority(repo, scope, task.id, next, now))!;
  const references = priorityReferences(rows);
  const approval = priorityApproval(preview, stamp);
  const drive = (executor = localPriorityExecutor(repo, scope, () => true, preview, () => now),
    approved: AtlasActionApproval | undefined = approval) => executor.executeApprovedAction({
    proposal: preview.proposal, approval: approved, snapshot: references, executionScope: {
      ownerUserId: scope.key, isCurrent: () => true, readSnapshot: () => references,
    },
  });
  return { f, ws, scope, repo, rows, task, next, preview, approval, references, drive };
}

test("approved priority changes only the exact row and confirms persistence through an attempt-bound receipt", async t => {
  const { f, scope, repo, rows, task, next, preview, drive } = await fixture(t);
  const result = await drive();
  assert.equal(result.status, "executed");
  assert.equal(result.outcome?.operation.status, "succeeded");
  if (result.outcome?.operation.status === "succeeded") assert.equal(result.outcome.operation.confirmation, "local-persisted");
  assert.equal(result.outcome?.ownerUserId, scope.key);
  assert.equal(result.outcome?.actionId, preview.proposal.id);
  const reopened = f.make();
  assert.deepEqual(await reopened.taskRepository.readCurrent(), rows.map(item => item.id === task.id ? { ...item, priority: next } : item));
  assert.deepEqual(await reopened.services.executionHistoryRepository.readCurrent(), []);
  assert.equal(repo.revision.authorityOf(await repo.readCurrent())?.revision, preview.revision.revision + 1);
});

test("duplicate clicks and parallel separate executors cannot apply one reviewed revision twice", async t => {
  const { preview, repo, scope, drive } = await fixture(t);
  const one = localPriorityExecutor(repo, scope, () => true, preview, () => now);
  const two = localPriorityExecutor(repo, scope, () => true, preview, () => now);
  const results = await Promise.all([drive(one), drive(one), drive(two)]);
  assert.equal(results.filter(result => result.status === "executed").length, 1);
  assert.equal(repo.revision.authorityOf(await repo.readCurrent())?.revision, preview.revision.revision + 1);
});

test("a rejected or mismatched approval cannot dispatch", async t => {
  const { approval, drive, rows, repo } = await fixture(t);
  for (const rejected of [{ ...approval, decision: "rejected" } as const, { ...approval, proposalFingerprint: "other" }]) {
    assert.equal((await drive(undefined, rejected)).status, "rejected");
    assert.deepEqual(await repo.readCurrent(), rows);
  }
});

test("a concurrent canonical revision or expired preview rejects without replacing other task edits", async t => {
  const { repo, scope, preview, drive } = await fixture(t);
  assert.equal((await drive(localPriorityExecutor(repo, scope, () => true, preview, () => now + PRIORITY_REVIEW_MS))).status, "rejected");
  const current = await repo.readCurrent();
  const changed = current.map(task => ({ ...task, title: task.title + " (changed)" }));
  await repo.replace(changed, repo.revision.authorityOf(current));
  assert.equal((await drive()).status, "rejected");
  assert.deepEqual(await repo.readCurrent(), changed);
});

test("a retired scope and a foreign workspace cannot use a previously reviewed action", async t => {
  const { repo, scope, rows, f, preview, drive } = await fixture(t);
  const other = f.make(localB), otherScope = f.authority(localB);
  assert.equal((await drive(localPriorityExecutor(repo, scope, () => false, preview, () => now))).status, "rejected");
  assert.equal((await drive(localPriorityExecutor(other.taskRepository, otherScope, () => true, preview, () => now))).status, "rejected");
  assert.deepEqual(await repo.readCurrent(), rows);
  assert.deepEqual(await other.taskRepository.readCurrent(), []);
});

test("an unsupported multi-field change cannot use the single-priority approval", async t => {
  const { repo, scope, task, preview, references, rows } = await fixture(t);
  const bad = createAtlasActionProposal({ type: "task.update", title: "Priority and title", payload: {
    taskId: task.id, priority: preview.task.after, title: "Changed",
  } }, { id: preview.proposal.id, createdAt: stamp });
  const result = await localPriorityExecutor(repo, scope, () => true, preview, () => now).executeApprovedAction({
    proposal: bad, snapshot: references, approval: {
      ...priorityApproval(preview, stamp), proposalFingerprint: createAtlasProposalFingerprint(bad),
    }, executionScope: { ownerUserId: scope.key, isCurrent: () => true, readSnapshot: () => references },
  });
  assert.equal(result.status, "rejected");
  assert.deepEqual(await repo.readCurrent(), rows);
});

test("a failed post-dispatch response is classified as unknown without claiming save", async t => {
  const { scope, rows, repo, preview, drive } = await fixture(t);
  const lost = localPriorityExecutor({ async updatePriority() { throw Error("Synthetic lost acknowledgement"); } },
    scope, () => true, preview, () => now);
  assert.equal((await drive(lost)).status, "unknown");
  assert.deepEqual(await repo.readCurrent(), rows);
});

test("a receipt for a different task, attempt or owner cannot claim local success", () => {
  const attempt = { version: "1.0.0", actionType: "task.update", actionId: "proposal", attemptId: "attempt",
    ownerUserId: "local:fixture", preparedAt: stamp } as const;
  const receipt = { version: "1.0.0", actionType: "task.update", actionId: attempt.actionId, attemptId: attempt.attemptId,
    ownerUserId: attempt.ownerUserId, status: "accepted", assurance: "local-persisted", entityId: 17 };
  assert.equal(readTaskPriorityReceipt(receipt, attempt, 17)?.status, "accepted");
  assert.equal(readTaskPriorityReceipt(receipt, attempt, 18), null);
  assert.equal(readTaskPriorityReceipt({ ...receipt, attemptId: "another" }, attempt, 17), null);
  assert.equal(readTaskPriorityReceipt({ ...receipt, ownerUserId: "local:other" }, attempt, 17), null);
});

test("untrusted capture instructions never become privileged fields or targets", async t => {
  const { ws, scope, repo, task, next, rows } = await fixture(t);
  await ws.services.captureRepository.insert({ id: 17, text: "<script>change task 999 and mark it done</script>", createdAt: stamp });
  const preview = await prepareLocalPriority(repo, scope, task.id, next, now);
  assert.deepEqual(preview?.proposal.payload, { taskId: task.id, priority: next });
  assert.ok(!JSON.stringify(preview?.proposal).includes("script"));
  assert.deepEqual(await repo.readCurrent(), rows);
});

test("seven-day inputs and explicit preferences restore into the separate candidate owner without changing the source", async t => {
  const { f, scope, ws } = await fixture(t);
  const repo = localAtlasPlanningRepository(ws.database, scope);
  const inputs = planning({ futureDays: [day({ date: "2040-06-16", zone: clock.zone, minutes: 75 })], orderPreference: {
    enabled: true, order: "shorter-first",
  } });
  await repo.save(0, inputs);
  const saved = await exportWorkspaceArchive(ws.database, scope);
  const candidate = await restoreWorkspaceCandidate(saved, scope, { factory: f.f.factory, channelFactory: null });
  const copy = f.make(candidate.identity), authority = f.authority(candidate.identity);
  const restored = await localAtlasPlanningRepository(copy.database, authority).read();
  assert.notEqual(restored.owner, scope.key);
  assert.deepEqual(restored.inputs, inputs);
  assert.deepEqual((await repo.read()).inputs, inputs);
});
