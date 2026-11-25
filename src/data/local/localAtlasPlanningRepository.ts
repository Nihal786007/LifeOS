import {
  EMPTY_PLANNING_INPUTS, PRIME_DATASET, PRIME_ID, validPlanningInputRow, validPlanningInputs,
  type PlanningInputRow, type PlanningInputs,
} from "../../atlas/prime/planningInputs.ts";
import { workspaceKey } from "../../workspace/workspaceIdentity.ts";
import type { TaskExecutionAuthority } from "../tasks/taskExecutionBoundary";
import { LocalStorageError } from "./localStorageError.ts";
import type { LocalWorkspaceDatabase } from "./localWorkspaceDatabase";

/** Local Personal planning inputs use the same owner and optimistic revision fencing as dashboard layouts. */
export function localAtlasPlanningRepository(db: LocalWorkspaceDatabase, scope: TaskExecutionAuthority) {
  const owner = workspaceKey(db.identity);
  const authorize = () => {
    if (db.identity.kind !== "local" || scope.key !== owner) throw new LocalStorageError("authority-mismatch");
    scope.assertCurrent();
  };
  function decode(value: unknown): PlanningInputRow {
    if (value === undefined) return { version: 1, owner, revision: 0, inputs: EMPTY_PLANNING_INPUTS };
    if (!validPlanningInputRow(value, owner)) throw new LocalStorageError("invalid-record");
    return value;
  }
  return {
    async read() {
      authorize();
      const row = await db.transaction<PlanningInputRow>("readonly", tx => tx.get(PRIME_DATASET, PRIME_ID, value => {
        authorize();
        tx.result(decode(value));
      }));
      authorize();
      return row;
    },
    subscribe(notify: () => void) { authorize(); return db.subscribe(PRIME_DATASET, notify); },
    async save(expectedRevision: number, inputs: PlanningInputs) {
      authorize();
      if (!validPlanningInputs(inputs)) throw new LocalStorageError("invalid-record");
      const saved = structuredClone(inputs);
      const row = await db.transaction<PlanningInputRow>("readwrite", tx => tx.get(PRIME_DATASET, PRIME_ID, value => {
        authorize();
        if (decode(value).revision !== expectedRevision || !Number.isSafeInteger(expectedRevision + 1)) {
          throw new LocalStorageError("revision-conflict");
        }
        const next: PlanningInputRow = { version: 1, owner, revision: expectedRevision + 1, inputs: saved };
        tx.put(PRIME_DATASET, PRIME_ID, next);
        tx.result(next);
      }));
      authorize();
      return row;
    },
  };
}
