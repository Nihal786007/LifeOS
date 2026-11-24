import { openLocalConnection } from "../data/local/indexedDBConnection.ts";
import { LocalStorageError, storageError } from "../data/local/localStorageError.ts";
import { createLocalDataServices } from "../data/local/createLocalDataServices.ts";
import { localWorkspaceIdentity } from "../workspace/workspaceIdentity.ts";
import { restoreWorkspaceCandidate } from "../data/recovery/restoreWorkspaceCandidate.ts";

const REGISTRY = "lifeos-personal-selection-v1";
const STORE = "selection";
const KEY = "current";
const CHANGE = "lifeos-personal-selection-change-v1";
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export type Selection = {
  version: 1;
  revision: number;
  active: string | null;
  creating: { id: string; ticket: string } | null;
  previous: string | null;
};

export type PersonalWorkspace = ReturnType<typeof createLocalDataServices>;
export type PersonalSelection = { selection: Selection; workspace: PersonalWorkspace | null };
export type VerifiedCandidate = Awaited<ReturnType<typeof restoreWorkspaceCandidate>>;
function validId(value: unknown): value is string { return typeof value === "string" && UUID.test(value); }

function validate(value: unknown): Selection {
  const row = value as Selection;
  if (!row || typeof row !== "object" || Object.keys(row).length !== 5 || row.version !== 1 ||
      !Number.isSafeInteger(row.revision) || row.revision < 0 ||
      !(row.active === null || validId(row.active)) || !(row.previous === null || validId(row.previous)) ||
      (row.previous !== null && (row.active === null || row.previous === row.active)) ||
      !(row.creating === null || (row.active === null && row.creating && validId(row.creating.id) && validId(row.creating.ticket)))) {
    throw new LocalStorageError("schema-mismatch");
  }
  return row;
}

/** One durable selector row. Workspace data remain in their canonical databases. */
export class PersonalRegistry {
  private readonly getFactory: () => IDBFactory;
  private readonly candidates = new WeakMap<VerifiedCandidate, { id: string; expected: Selection }>();
  private readonly listeners = new Set<() => void>();

  constructor(factory?: IDBFactory) {
    this.getFactory = () => {
      try {
        const available = factory ?? globalThis.indexedDB;
        if (available) return available;
      } catch { /* Use a fixed error without browser details. */ }
      throw new LocalStorageError("unavailable");
    };
  }

  private async access(change?: (current: Selection) => Selection) {
    const { promise } = openLocalConnection({
      factory: this.getFactory(), name: REGISTRY, version: 1,
      upgrade(database, _tx, oldVersion) {
        if (oldVersion !== 0) throw new LocalStorageError("schema-mismatch");
        database.createObjectStore(STORE).add({ version: 1, revision: 0, active: null, creating: null, previous: null }, KEY);
      },
      onRetired() {}, onUnexpectedClose() {},
    });
    const database = await promise;
    try {
      if (database.objectStoreNames.length !== 1 || !database.objectStoreNames.contains(STORE)) {
        throw new LocalStorageError("schema-mismatch");
      }
      return await new Promise<Selection>((resolve, reject) => {
        const tx = database.transaction(STORE, change ? "readwrite" : "readonly");
        const store = tx.objectStore(STORE);
        let result: Selection;
        let error: unknown;
        const request = store.get(KEY);
        request.onsuccess = () => {
          try {
            if (store.keyPath !== null || store.autoIncrement || store.indexNames.length !== 0) throw new LocalStorageError("schema-mismatch");
            const current = validate(request.result);
            result = change ? validate(change(current)) : current;
            if (change && result !== current) store.put(result, KEY);
          } catch (cause) {
            error = cause;
            tx.abort();
          }
        };
        tx.onabort = () => reject(storageError(error ?? tx.error, "aborted"));
        tx.oncomplete = () => resolve(result);
      });
    } finally {
      database.close();
    }
  }

  read() { return this.access(); }

  watch(listener: () => void) {
    this.listeners.add(listener);
    let channel: BroadcastChannel | undefined;
    try { channel = new BroadcastChannel(CHANGE); channel.addEventListener("message", listener); }
    catch { /* Foreground and focus checks cover unavailable broadcast. */ }
    return () => { this.listeners.delete(listener); channel?.close(); };
  }

  private publish() {
    for (const listener of this.listeners) {
      try { listener(); } catch { /* Selection is already committed. */ }
    }
    try {
      const channel = new BroadcastChannel(CHANGE);
      channel.postMessage("check");
      channel.close();
    } catch { /* Foreground checks remain available. */ }
  }

  private matches(current: Selection, expected: Selection) {
    if (current.revision !== expected.revision || current.active !== expected.active ||
        current.previous !== expected.previous || current.creating || expected.creating) {
      throw new LocalStorageError("revision-conflict");
    }
  }

  private async open(selection: Selection): Promise<PersonalSelection> {
    if (!selection.active) return { selection, workspace: null };
    const workspace = createLocalDataServices(localWorkspaceIdentity(selection.active), {
      factory: this.getFactory(), requireExisting: true, requireCurrentSchema: true,
    });
    try {
      await workspace.initialize();
      return { selection, workspace };
    } catch (error) {
      workspace.close();
      throw error;
    }
  }

  private async finishCreation(selection: Selection) {
    const reserved = selection.creating;
    if (!reserved) return this.open(selection);
    const workspace = createLocalDataServices(localWorkspaceIdentity(reserved.id), {
      factory: this.getFactory(), creationTicket: reserved.ticket, requireCurrentSchema: true,
    });
    try {
      await workspace.initialize();
      const committed = await this.access(current => {
        if (current.active === reserved.id && !current.creating) return current;
        if (current.revision !== selection.revision || current.creating?.id !== reserved.id ||
            current.creating.ticket !== reserved.ticket) throw new LocalStorageError("revision-conflict");
        return { ...current, revision: current.revision + 1, active: reserved.id, creating: null };
      });
      this.publish();
      return { selection: committed, workspace };
    } catch (error) {
      workspace.close();
      throw error;
    }
  }

  async startFresh(): Promise<PersonalSelection> {
    const selected = await this.access(current => {
      if (current.active || current.creating) return current;
      return { ...current, revision: current.revision + 1, creating: { id: crypto.randomUUID(), ticket: crypto.randomUUID() } };
    });
    return this.resolveSelection(selected);
  }

  private async resolveSelection(selection: Selection): Promise<PersonalSelection> {
    const result = await this.finishCreation(selection);
    try {
      this.matches(await this.read(), result.selection);
      return result;
    } catch (error) {
      result.workspace?.close();
      throw error;
    }
  }

  async reopen() { return this.resolveSelection(await this.read()); }

  async prepareRestore(archive: string, expected: Selection, signal?: AbortSignal) {
    this.matches(await this.read(), expected);
    const key = "local:" + (expected.active ?? crypto.randomUUID());
    const candidate = await restoreWorkspaceCandidate(archive, { key, assertCurrent: () => signal?.throwIfAborted() },
      { factory: this.getFactory() });
    signal?.throwIfAborted();
    this.matches(await this.read(), expected);
    if (candidate.identity.kind !== "local") throw new LocalStorageError("authority-mismatch");
    this.candidates.set(candidate, { id: candidate.identity.workspaceId, expected: structuredClone(expected) });
    return candidate;
  }

  private async select(id: string, expected: Selection, drain: () => Promise<void>) {
    this.matches(await this.read(), expected);
    await drain();
    const target = await this.open({ ...expected, active: id, previous: expected.active });
    target.workspace?.close();
    const result = await this.access(current => {
      this.matches(current, expected);
      return { ...current, active: id, previous: current.active, revision: current.revision + 1 };
    });
    this.publish();
    return result;
  }

  async activate(candidate: VerifiedCandidate, drain: () => Promise<void>) {
    const verified = this.candidates.get(candidate);
    if (!verified) throw new LocalStorageError("authority-mismatch");
    const selection = await this.select(verified.id, verified.expected, drain);
    this.candidates.delete(candidate);
    return selection;
  }

  async usePrevious(expected: Selection, drain: () => Promise<void>) {
    if (!expected.previous) throw new LocalStorageError("invalid-record");
    return this.select(expected.previous, expected, drain);
  }
}
