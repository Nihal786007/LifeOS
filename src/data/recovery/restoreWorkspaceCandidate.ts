import { LocalWorkspaceDatabase } from "../local/localWorkspaceDatabase.ts";
import type { LocalDatabaseOptions, LocalRecord } from "../local/localWorkspaceDatabase";
import { createLocalDataServices } from "../local/createLocalDataServices.ts";
import { LocalStorageError } from "../local/localStorageError.ts";
import { check, recordObject } from "../local/localRecordValidation.ts";
import { localWorkspaceIdentity, workspaceKey } from "../../workspace/workspaceIdentity.ts";
import type { TaskExecutionAuthority } from "../tasks/taskExecutionBoundary";
import {
  ARCHIVE_DATASETS, canonicalArchiveJSON, exportWorkspaceArchive, parseWorkspaceArchive,
} from "./workspaceArchive.ts";
import { DASHBOARD_DATASET, isConnected, validDashboardRow, withConnection } from "../../personal/widgets/widgetLayout.ts";
import { PRIME_DATASET, validPlanningInputRow } from "../../atlas/prime/planningInputs.ts";

type Options = Pick<LocalDatabaseOptions, "factory" | "channelFactory">;

/** Restore into a fresh, unpublished candidate. This never swaps the active workspace. */
export async function restoreWorkspaceCandidate(text: string, requester: TaskExecutionAuthority, options: Options = {}) {
  const authorize = () => {
    if (!/^local:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(requester.key)) {
      throw new LocalStorageError("authority-mismatch");
    }
    requester.assertCurrent();
  };
  authorize();
  const archive = await parseWorkspaceArchive(text);
  authorize();

  const identity = localWorkspaceIdentity(crypto.randomUUID());
  const owner = workspaceKey(identity);
  check(identity.kind === "local" && identity.workspaceId !== archive.workspaceId && owner !== requester.key);
  const rows: LocalRecord[] = [];
  for (const dataset of ARCHIVE_DATASETS) {
    // Receipts belong to the original execution namespace. They are never made
    // live in a new workspace. Canonical History remains the source of XP.
    if (dataset.endsWith("-receipts") || dataset === "local-revisions") continue;
    for (const original of archive.data[dataset]) {
      const value = original.value;
      check(recordObject(value));
      if (dataset === "captures") {
        rows.push(original);
        continue;
      }
      const remapped = { ...value, owner };
      if (dataset === "focus-active-sessions") {
        check(recordObject(value.session));
        rows.push({ ...original, value: { ...remapped, revision: 0,
          session: { ...value.session, accountScope: identity.workspaceId } } });
      } else {
        rows.push({ ...original, value: remapped });
      }
    }
  }
  for (const row of archive.data[DASHBOARD_DATASET] ?? []) {
    check(validDashboardRow(row.value, "local:" + archive.workspaceId));
    const widgets = row.value.widgets?.map(widget => isConnected(widget)
      ? withConnection(widget, false) : widget) ?? null;
    rows.push({ ...row, value: { ...row.value, widgets, owner, revision: 1 } });
  }
  for (const row of archive.data[PRIME_DATASET] ?? []) {
    check(validPlanningInputRow(row.value, "local:" + archive.workspaceId));
    rows.push({ ...row, value: { ...row.value, owner, revision: 1 } });
  }

  const candidate = new LocalWorkspaceDatabase(identity, {
    factory: options.factory, channelFactory: options.channelFactory, requireNew: true,
  });
  try {
    await candidate.transaction("readwrite", tx => {
      authorize();
      // A migrated source revision never authorizes a write in the candidate.
      tx.list("local-revisions", revisions => {
        authorize();
        for (const row of revisions) {
          check(recordObject(row.value));
          tx.put(row.collection, row.id, { ...row.value, revision: 1 });
        }
        for (const row of rows) {
          const value = row.value;
          if (row.collection === "profiles") {
            check(recordObject(value) && recordObject(value.record));
            tx.add(row.collection, row.id, { ...value, record: { ...value.record, xp: 0, level: 1 } });
          } else {
            tx.add(row.collection, row.id, value);
          }
        }
      });
    });
  } finally {
    candidate.close();
  }

  authorize();
  const reopened = createLocalDataServices(identity, { factory: options.factory, channelFactory: options.channelFactory });
  try {
    await reopened.initialize();
    const authority = { key: owner, assertCurrent: authorize };
    const verification = await parseWorkspaceArchive(await exportWorkspaceArchive(reopened.database, authority));
    const verifyContent = (items: LocalRecord[]) => canonicalArchiveJSON([...items].sort((a, b) =>
      a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    for (const dataset of ARCHIVE_DATASETS) {
      if (dataset === "local-revisions") {
        check(verification.data[dataset].every(row => recordObject(row.value) && row.value.owner === owner && row.value.revision === 1));
      } else {
        check(verifyContent(verification.data[dataset]) === verifyContent(rows.filter(row => row.collection === dataset)));
      }
    }
    for (const dataset of [DASHBOARD_DATASET, PRIME_DATASET] as const) {
      check(verifyContent(verification.data[dataset] ?? []) ===
        verifyContent(rows.filter(row => row.collection === dataset)));
    }
    authorize();
    return { identity, inventory: verification.inventory };
  } finally {
    reopened.close();
  }
}
