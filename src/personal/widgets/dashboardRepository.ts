import type { LocalWorkspaceDatabase } from "../../data/local/localWorkspaceDatabase.ts";
import { LocalStorageError } from "../../data/local/localStorageError.ts";
import { workspaceKey } from "../../workspace/workspaceIdentity.ts";
import type { TaskExecutionAuthority } from "../../data/tasks/taskExecutionBoundary.ts";
import { DASHBOARD_DATASET, DASHBOARD_ID, validDashboardRow, validWidgets, type DashboardRow, type WidgetInstance } from "./widgetLayout.ts";

export function dashboardRepository(db: LocalWorkspaceDatabase, scope: TaskExecutionAuthority) {
  const owner = workspaceKey(db.identity);
  const authorize = () => {
    if (db.identity.kind !== "local" || scope.key !== owner) throw new LocalStorageError("authority-mismatch");
    scope.assertCurrent();
  };
  const decode = (value: unknown): DashboardRow => {
    if (value === undefined) return { version: 1, owner, revision: 0, widgets: null };
    if (!validDashboardRow(value, owner)) throw new LocalStorageError("invalid-record");
    return value;
  };
  return {
    read: async () => {
      authorize();
      const row = await db.transaction<DashboardRow>("readonly", tx => tx.get(DASHBOARD_DATASET, DASHBOARD_ID, value => {
        authorize(); tx.result(decode(value));
      }));
      authorize(); return row;
    },
    subscribe: (listener: () => void) => { authorize(); return db.subscribe(DASHBOARD_DATASET, listener); },
    save: async (revision: number, widgets: WidgetInstance[] | null) => {
      authorize();
      const snapshot = structuredClone(widgets);
      if (snapshot !== null && !validWidgets(snapshot)) throw new LocalStorageError("invalid-record");
      const row = await db.transaction<DashboardRow>("readwrite", tx => tx.get(DASHBOARD_DATASET, DASHBOARD_ID, value => {
        authorize();
        if (decode(value).revision !== revision || !Number.isSafeInteger(revision + 1)) throw new LocalStorageError("revision-conflict");
        const next: DashboardRow = { version: 1, owner, revision: revision + 1, widgets: snapshot };
        tx.put(DASHBOARD_DATASET, DASHBOARD_ID, next);
        tx.result(next);
      }));
      authorize(); return row;
    },
  };
}
