import { IDBFactory } from "fake-indexeddb";
import type { TestContext } from "node:test";
import { localWorkspaceIdentity } from "../../src/workspace/workspaceIdentity.ts";
import type { WorkspaceIdentity } from "../../src/workspace/workspaceIdentity.ts";
import { LocalWorkspaceDatabase, localDatabaseName } from "../../src/data/local/localWorkspaceDatabase.ts";
import type { LocalDatabaseOptions } from "../../src/data/local/localWorkspaceDatabase.ts";

export const localA = localWorkspaceIdentity("11111111-1111-4111-8111-111111111111");
export const localB = localWorkspaceIdentity("22222222-2222-4222-8222-222222222222");

/** Each test owns its own in-memory factory, never browser-global IndexedDB. */
export function indexedFixture(test: TestContext) {
  const raw = new IDBFactory();
  const connections = new Set<IDBDatabase>();
  const databases = new Set<LocalWorkspaceDatabase>();
  const names = new Set<string>();
  const factory = new Proxy(raw, {
    get(target, property) {
      if (property === "open") return (name: string, version?: number) => {
        names.add(name);
        const request = version === undefined ? target.open(name) : target.open(name, version);
        request.addEventListener("success", () => { connections.add(request.result); });
        return request;
      };
      const value = Reflect.get(target, property);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  const database = (identity: WorkspaceIdentity = localA, options: LocalDatabaseOptions = {}) => {
    const db = new LocalWorkspaceDatabase(identity, { factory, channelFactory: null, ...options });
    databases.add(db); return db;
  };
  const native = (name = localDatabaseName(localA), version?: number,
    upgrade?: (db: IDBDatabase, tx: IDBTransaction) => void) => new Promise<IDBDatabase>((resolve, reject) => {
    const request = version === undefined ? factory.open(name) : factory.open(name, version);
    request.onupgradeneeded = () => upgrade?.(request.result, request.transaction!);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
  test.after(async () => {
    for (const db of databases) db.close();
    for (const connection of connections) connection.close();
    // All names belong to this disposable factory; never enumerate real browser data.
    for (const name of names) await new Promise<void>((resolve, reject) => {
      const request = raw.deleteDatabase(name);
      request.onsuccess = () => resolve(); request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error("Synthetic cleanup was blocked"));
    });
  });
  return { factory, raw, connections, database, native };
}

export function readRecord(db: LocalWorkspaceDatabase, collection = "synthetic", id = "1") {
  return db.transaction<unknown>("readonly", tx => tx.get(collection, id, value => tx.result(value)));
}
export function putRecord(db: LocalWorkspaceDatabase, value: unknown, id = "1") {
  return db.transaction<void>("readwrite", tx => tx.put("synthetic", id, value));
}
export function nativeTransaction<T>(db: IDBDatabase, store: string, mode: IDBTransactionMode,
  work: (tx: IDBTransaction, result: (value: T) => void) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode); let result: T;
    tx.oncomplete = () => resolve(result); tx.onabort = () => reject(tx.error);
    work(tx, value => { result = value; });
  });
}
