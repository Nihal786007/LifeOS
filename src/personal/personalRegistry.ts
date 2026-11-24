import { openLocalConnection } from "../data/local/indexedDBConnection.ts";
import { LocalStorageError, storageError } from "../data/local/localStorageError.ts";
import { createLocalDataServices } from "../data/local/createLocalDataServices.ts";
import { localWorkspaceIdentity } from "../workspace/workspaceIdentity.ts";

const REGISTRY = "lifeos-personal-selection-v1";
const STORE = "selection";
const KEY = "current";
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

  private async open(selection: Selection): Promise<PersonalSelection> {
    if (!selection.active) return { selection, workspace: null };
    const workspace = createLocalDataServices(localWorkspaceIdentity(selection.active), {
      factory: this.getFactory(), requireExisting: true,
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
      factory: this.getFactory(), creationTicket: reserved.ticket,
    });
    try {
      await workspace.initialize();
      const committed = await this.access(current => {
        if (current.active === reserved.id && !current.creating) return current;
        if (current.revision !== selection.revision || current.creating?.id !== reserved.id ||
            current.creating.ticket !== reserved.ticket) throw new LocalStorageError("revision-conflict");
        return { ...current, revision: current.revision + 1, active: reserved.id, creating: null };
      });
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
    return this.finishCreation(selected);
  }

  async reopen(): Promise<PersonalSelection> {
    return this.finishCreation(await this.read());
  }
}
