/** DTO only: no runtime/provider imports and no payload-bearing fingerprint. */
interface TaskReceiptIdentity {
  version: "1.0.0";
  actionId: string;
  attemptId: string;
  ownerUserId: string;
}
export type AtlasTaskCreationReceipt = TaskReceiptIdentity & { actionType: "task.create" } & (
  | { status: "accepted"; assurance: "canonical-accepted"; entityId: number }
  | { status: "rejected"; assurance: "not-applied" }
);
export type AtlasTaskPriorityReceipt = TaskReceiptIdentity & { actionType: "task.update" } & (
  | { status: "accepted"; assurance: "local-persisted"; entityId: number }
  | { status: "rejected"; assurance: "not-applied" }
);
