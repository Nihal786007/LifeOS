import type { SnapshotAuthority, SnapshotRevisionAccess, RevisionDomain } from "../revisionAuthority";
import type { LocalTransaction, LocalWorkspaceDatabase } from "./localWorkspaceDatabase";
import { workspaceKey } from "../../workspace/workspaceIdentity.ts";
import { LocalStorageError } from "./localStorageError.ts";
export const REVISION_DOMAINS = ["tasks", "planning", "history", "habits"] as const;
export const REVISION_COLLECTION = "local-revisions";
export interface Revisioned<T> { data: T; authority: SnapshotAuthority }

/** Authority belongs to the actual returned snapshot, not the repository's latest read. */
export class LocalRevisions<T extends object> implements SnapshotRevisionAccess<T> {
  private readonly snapshots = new WeakMap<T, SnapshotAuthority>();
  private readonly db: LocalWorkspaceDatabase;
  readonly domain: RevisionDomain;
  constructor(db: LocalWorkspaceDatabase, domain: RevisionDomain) { this.db = db; this.domain = domain; }
  authorityOf = (snapshot: T) => this.snapshots.get(snapshot);
  remember(value: Revisioned<T>): T {
    this.snapshots.set(value.data, Object.freeze({ ...value.authority })); return value.data;
  }
  rememberUnchanged(input: T, saved: T, authority: SnapshotAuthority) {
    // Only an actual successful commit may bind the unchanged input as a saved
    // snapshot. A background read never upgrades another snapshot's authority.
    try { if (JSON.stringify(input) === JSON.stringify(saved)) this.snapshots.set(input, Object.freeze({ ...authority })); }
    catch { /* Unsupported comparison means the caller must explicitly re-read. */ }
  }
  private parse(value: unknown): SnapshotAuthority {
    if (!value || typeof value !== "object" || Object.keys(value).length !== 4) throw new LocalStorageError("authority-mismatch");
    const v = value as SnapshotAuthority;
    if (v.version !== 1 || v.owner !== workspaceKey(this.db.identity) || v.domain !== this.domain || !Number.isSafeInteger(v.revision) || v.revision < 0) throw new LocalStorageError("authority-mismatch");
    return Object.freeze({ ...v });
  }
  readIn<R>(tx: LocalTransaction<R>, receive: (authority: SnapshotAuthority) => void) {
    tx.get(REVISION_COLLECTION, this.domain, value => receive(this.parse(value)));
  }
  /** Undefined snapshot authority has a fixed bootstrap expectation of zero. It
   * never advances with background reads and cannot overwrite a newer revision. */
  writeIn<R>(tx: LocalTransaction<R>, expected: SnapshotAuthority | undefined,
    receive: (next: SnapshotAuthority) => void, freshCommand = false) {
    const captured = expected === undefined ? undefined : this.parse(expected);
    this.readIn(tx, current => {
      const revision = captured?.revision ?? (freshCommand ? current.revision : 0);
      if (revision !== current.revision) throw new LocalStorageError("revision-conflict");
      if (!Number.isSafeInteger(current.revision + 1)) throw new LocalStorageError("invalid-record");
      const next = Object.freeze({ ...current, revision: current.revision + 1 });
      tx.put(REVISION_COLLECTION, this.domain, next); receive(next);
    });
  }
}
