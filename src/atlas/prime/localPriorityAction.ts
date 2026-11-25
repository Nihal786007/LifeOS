import type { Task, TaskPriority } from "../../shared/types";
import type { TaskExecutionAuthority } from "../../data/tasks/taskExecutionBoundary";
import type { IndexedDBTaskRepository } from "../../data/local/indexedDBCanonicalRepositories";
import type { SnapshotAuthority } from "../../data/revisionAuthority";
import { AtlasActionExecutor } from "../actions/actionExecutor.ts";
import { createAtlasActionProposal, createAtlasProposalFingerprint } from "../actions/proposal.ts";
import type { AtlasActionApproval, AtlasActionEntitySnapshot } from "../actions/types";

export const PRIORITY_REVIEW_MS = 5 * 60_000;
export async function prepareLocalPriority(
  repository: Pick<IndexedDBTaskRepository, "readCurrent" | "revision">, owner: TaskExecutionAuthority,
  taskId: number, after: TaskPriority, now: number,
) {
  owner.assertCurrent();
  const records = await repository.readCurrent();
  owner.assertCurrent();
  const revision = repository.revision.authorityOf(records);
  const record = records.find(task => task.id === taskId);
  if (!record || record.completed || record.priority === after || revision?.owner !== owner.key || !owner.key.startsWith("local:")) return null;
  const proposal = createAtlasActionProposal({
    type: "task.update", title: "Change one task priority",
    payload: { taskId, priority: after }, rationale: "Review an exact priority change for this open task.",
  }, { id: "atlas-action:" + crypto.randomUUID(), createdAt: new Date(now).toISOString() });
  Object.freeze(proposal.payload);
  return Object.freeze({
    task: Object.freeze({ id: record.id, title: record.title, before: record.priority, after }),
    revision: Object.freeze({ ...revision }),
    proposal: Object.freeze(proposal),
  });
}
export type PriorityPreview = NonNullable<Awaited<ReturnType<typeof prepareLocalPriority>>>;

/** Use ATLAS's permission and fingerprint boundary; native commit supplies the stronger local receipt. */
export function localPriorityExecutor(
  repository: Pick<IndexedDBTaskRepository, "updatePriority">, owner: TaskExecutionAuthority,
  isCurrent: () => boolean, preview: PriorityPreview, now = Date.now,
) {
  const { task, revision } = preview;
  const expected: SnapshotAuthority = { ...revision };
  const fingerprint = createAtlasProposalFingerprint(preview.proposal);
  const createdAt = Date.parse(preview.proposal.createdAt);
  return new AtlasActionExecutor({
    async execute(candidate, attempt) {
      if (!attempt || candidate.type !== "task.update" || candidate.payload.taskId !== task.id || candidate.payload.priority !== task.after ||
          !isCurrent() || attempt.ownerUserId !== owner.key || now() < createdAt ||
          now() - createdAt >= PRIORITY_REVIEW_MS || createAtlasProposalFingerprint(candidate) !== fingerprint) {
        return { executed: false };
      }
      const committed = await repository.updatePriority({ taskId: task.id, before: task.before, after: task.after, expected }, {
        key: owner.key,
        assertCurrent() {
          if (!isCurrent() || now() - createdAt >= PRIORITY_REVIEW_MS) throw Error("Approval has expired or the workspace changed.");
          owner.assertCurrent();
        },
      });
      const identity = { version: "1.0.0" as const, actionType: "task.update" as const, actionId: attempt.actionId,
        attemptId: attempt.attemptId, ownerUserId: owner.key };
      return { receipt: committed ? { ...identity, status: "accepted", assurance: "local-persisted", entityId: task.id }
        : { ...identity, status: "rejected", assurance: "not-applied" } };
    },
  });
}

export function priorityApproval(preview: PriorityPreview, decidedAt: string): AtlasActionApproval {
  return { version: "1.1.0", source: "user", decision: "approved", decidedAt, actionId: preview.proposal.id,
    proposalFingerprint: createAtlasProposalFingerprint(preview.proposal) };
}

export function priorityReferences(tasks: readonly Task[]): AtlasActionEntitySnapshot {
  return { taskIds: tasks.map(task => task.id), completedTaskIds: tasks.filter(task => task.completed).map(task => task.id),
    monthlyOutcomeIds: [], weeklyFocusIds: [], habitIds: [] };
}
