import type { WorkspaceIdentity } from "../../workspace/workspaceIdentity.ts";
import { localWorkspaceIdentity, workspaceKey } from "../../workspace/workspaceIdentity.ts";
import { openLocalConnection } from "./indexedDBConnection.ts";
import { LocalStorageError, storageError } from "./localStorageError.ts";
import { REVISION_COLLECTION, REVISION_DOMAINS } from "./localRevisions.ts";

export const LOCAL_SCHEMA_VERSION = 4;
export const LOCAL_RECORDS_STORE = "records";
const META = "metadata";
const PREFIX = "lifeos-universal-local-";
export interface LocalRecord { collection: string; id: string; value: unknown }
type Change = { collection: string };
type Channel = Pick<BroadcastChannel, "postMessage" | "close" | "addEventListener" | "removeEventListener">;
export interface LocalDatabaseOptions {
  factory?: IDBFactory;
  channelFactory?: ((name: string) => Channel) | null;
  /** Candidate recovery may only initialize a database that did not exist. */
  requireNew?: boolean;
  /** Opening an already selected workspace must not create an empty replacement. */
  requireExisting?: boolean;
  /** A Personal shell update must not run a workspace migration on startup. */
  requireCurrentSchema?: boolean;
  /** Match a persistent first-run reservation across interrupted creation. */
  creationTicket?: string;
}

const observers = new Map<string, Set<(event: Change) => void>>();
const collectionValid = (value: string) => typeof value === "string" && /^[a-z][a-z0-9_-]{0,63}$/.test(value);
const idValid = (value: string) => typeof value === "string" && value.length > 0;

export function localDatabaseName(identity: WorkspaceIdentity): string {
  workspaceKey(identity);
  if (identity.kind !== "local") throw new LocalStorageError("invalid-record");
  return PREFIX + identity.workspaceId.toLowerCase();
}

export interface LocalTransaction<T> {
  get(collection: string, id: string, receive: (value: unknown | undefined) => void): void;
  list(collection: string, receive: (rows: LocalRecord[]) => void): void;
  add(collection: string, id: string, value: unknown): void;
  put(collection: string, id: string, value: unknown): void;
  remove(collection: string, id: string): void;
  result(value: T): void;
  abort(): void;
}

/** Per-workspace native storage. No Auth, PowerSync, localStorage or network imports. */
export class LocalWorkspaceDatabase {
  readonly identity: WorkspaceIdentity;
  readonly name: string;
  private readonly options: LocalDatabaseOptions;
  private database?: IDBDatabase;
  private opening?: Promise<void>;
  private cancelOpen?: () => void;
  private retired = false;
  private channel?: Channel;
  private readonly subscriptions = new Set<() => void>();

  constructor(identity: WorkspaceIdentity, options: LocalDatabaseOptions = {}) {
    this.name = localDatabaseName(identity);
    if (identity.kind !== "local") throw new LocalStorageError("invalid-record");
    this.identity = localWorkspaceIdentity(identity.workspaceId);
    this.options = { ...options };
  }

  open(): Promise<void> {
    if (this.retired) return Promise.reject(new LocalStorageError("closed"));
    if (this.database) return Promise.resolve();
    if (this.opening) return this.opening;
    this.opening = this.openOnce().catch(error => { this.opening = undefined; throw error; });
    return this.opening;
  }

  private async openOnce(): Promise<void> {
    let factory: IDBFactory | undefined;
    try { factory = this.options.factory ?? globalThis.indexedDB; }
    catch { throw new LocalStorageError("unavailable"); }
    if (!factory) throw new LocalStorageError("unavailable");
    let created = false;
    const opening = openLocalConnection({ factory, name: this.name, version: LOCAL_SCHEMA_VERSION,
      upgrade: (database, transaction, oldVersion, fail) => {
        if (this.options.requireNew && oldVersion !== 0) throw new LocalStorageError("constraint");
        if (this.options.requireExisting && oldVersion === 0) throw new LocalStorageError("schema-mismatch");
        if (this.options.requireCurrentSchema && oldVersion !== 0) throw new LocalStorageError("schema-mismatch");
        created = oldVersion === 0;
        if (oldVersion > 3) throw new LocalStorageError("version-mismatch");
        if (oldVersion === 0) {
          database.createObjectStore(META, { keyPath: "key" });
          database.createObjectStore(LOCAL_RECORDS_STORE, { keyPath: ["collection", "id"] }).createIndex("by-collection", "collection");
        }
        if (!database.objectStoreNames.contains(META) || !database.objectStoreNames.contains(LOCAL_RECORDS_STORE) || database.objectStoreNames.length !== 2) throw new LocalStorageError("schema-mismatch");
        const metadata = transaction.objectStore(META);
        const records = transaction.objectStore(LOCAL_RECORDS_STORE);
        if (metadata.keyPath !== "key" || metadata.autoIncrement || records.autoIncrement ||
          JSON.stringify(records.keyPath) !== JSON.stringify(["collection", "id"]) ||
          !records.indexNames.contains("by-collection") || records.index("by-collection").keyPath !== "collection" ||
          records.index("by-collection").unique || records.index("by-collection").multiEntry ||
          records.indexNames.length !== (oldVersion < 2 ? 1 : 2) || (oldVersion >= 2 &&
            (!records.indexNames.contains("by-domain-order") || JSON.stringify(records.index("by-domain-order").keyPath) !== JSON.stringify(["collection", "value.order"]) ||
              records.index("by-domain-order").unique || records.index("by-domain-order").multiEntry))) {
          throw new LocalStorageError("schema-mismatch");
        }
        if (oldVersion < 2) records.createIndex("by-domain-order", ["collection", "value.order"]);
        const next = { key: "workspace", owner: workspaceKey(this.identity), version: LOCAL_SCHEMA_VERSION };
        const missingDomains = oldVersion === 3 ? ["habits"] as const : REVISION_DOMAINS;
        const revisions = () => { for (const domain of missingDomains) records.add({ collection: REVISION_COLLECTION, id: domain,
          value: { version: 1, owner: next.owner, domain, revision: oldVersion === 0 ? 0 : 1 } }); };
        if (oldVersion === 0) {
          metadata.add(this.options.creationTicket ? { ...next, creationTicket: this.options.creationTicket } : next);
          revisions();
        }
        else {
          const request = metadata.get("workspace");
          request.onsuccess = () => {
            if (!request.result || request.result.owner !== next.owner || request.result.version !== oldVersion) fail(new LocalStorageError("schema-mismatch"));
            else if (this.options.creationTicket && request.result.creationTicket !== this.options.creationTicket) {
              fail(new LocalStorageError("authority-mismatch"));
            } else {
              metadata.put({ ...request.result, ...next });
              revisions();
            }
          };
        }
      },
      onRetired: () => this.close(), onUnexpectedClose: () => this.close(),
    });
    this.cancelOpen = opening.cancel;
    const database = await opening.promise;
    if (this.retired) { database.close(); throw new LocalStorageError("closed"); }
    try {
      if (this.options.requireNew && !created) throw new LocalStorageError("constraint");
      if (database.version !== LOCAL_SCHEMA_VERSION || database.objectStoreNames.length !== 2 ||
        !database.objectStoreNames.contains(META) || !database.objectStoreNames.contains(LOCAL_RECORDS_STORE)) {
        throw new LocalStorageError("schema-mismatch");
      }
      await new Promise<void>((resolve, reject) => {
        const transaction = database.transaction([META, LOCAL_RECORDS_STORE], "readonly");
        const store = transaction.objectStore(LOCAL_RECORDS_STORE);
        const metadata = transaction.objectStore(META);
        let valid = metadata.keyPath === "key" && !metadata.autoIncrement && !store.autoIncrement &&
          JSON.stringify(store.keyPath) === JSON.stringify(["collection", "id"]) &&
          store.indexNames.length === 2 && store.indexNames.contains("by-domain-order") &&
          JSON.stringify(store.index("by-domain-order").keyPath) === JSON.stringify(["collection", "value.order"]) &&
          !store.index("by-domain-order").unique && !store.index("by-domain-order").multiEntry && store.indexNames.contains("by-collection") &&
          store.index("by-collection").keyPath === "collection" &&
          !store.index("by-collection").unique && !store.index("by-collection").multiEntry;
        const request = transaction.objectStore(META).get("workspace");
        request.onsuccess = () => {
          const row = request.result as Record<string, unknown> | undefined;
          valid = valid && !!row && row.owner === workspaceKey(this.identity) && row.version === LOCAL_SCHEMA_VERSION;
          if (this.options.creationTicket) valid = valid && row?.creationTicket === this.options.creationTicket;
        };
        transaction.oncomplete = () => valid ? resolve() : reject(new LocalStorageError("schema-mismatch"));
        transaction.onabort = () => reject(storageError(transaction.error, "schema-mismatch"));
      });
      if (this.retired) throw new LocalStorageError("closed");
      this.database = database;
      this.startChannel();
    } catch (error) { database.close(); throw storageError(error, "schema-mismatch"); }
    finally { this.cancelOpen = undefined; }
  }

  /** Schedule requests synchronously, or inside get/list callbacks. Never await in work. */
  async transaction<T>(mode: "readonly" | "readwrite", work: (transaction: LocalTransaction<T>) => void): Promise<T> {
    await this.open();
    if (this.retired || !this.database) throw new LocalStorageError("closed");
    const database = this.database;
    return new Promise<T>((resolve, reject) => {
      let transaction: IDBTransaction;
      try { transaction = database.transaction(LOCAL_RECORDS_STORE, mode); }
      catch (error) { reject(storageError(error, "transaction-failed")); return; }
      const store = transaction.objectStore(LOCAL_RECORDS_STORE);
      let result: T;
      let failure: LocalStorageError | undefined;
      const changed = new Set<string>();
      const fail = (error: unknown) => {
        failure ??= storageError(error, "transaction-failed");
        try { transaction.abort(); } catch { /* A terminal native event settles the promise. */ }
      };
      const sync = (operation: () => unknown) => {
        try {
          const value = operation();
          if (value && typeof value === "object" && "then" in value) {
            void Promise.resolve(value).catch(() => undefined);
            throw new LocalStorageError("invalid-transaction");
          }
        } catch (error) { fail(error); }
      };
      const key = (collection: string, id?: string) => {
        if (!collectionValid(collection) || (id !== undefined && !idValid(id))) throw new LocalStorageError("invalid-record");
      };
      const observe = <R>(request: IDBRequest<R>, receive?: (value: R) => void) => {
        request.onerror = () => { failure ??= storageError(request.error, "transaction-failed"); };
        if (receive) request.onsuccess = () => sync(() => receive(request.result));
      };
      const write = (collection: string, id: string, value: unknown, add: boolean) => {
        key(collection, id);
        if (mode !== "readwrite") throw new LocalStorageError("invalid-transaction");
        const row: LocalRecord = { collection, id, value };
        observe(add ? store.add(row) : store.put(row)); changed.add(collection);
      };
      const port: LocalTransaction<T> = {
        get: (collection, id, receive) => { key(collection, id); observe(store.get([collection, id]), row => {
          if (row !== undefined && (!row || row.collection !== collection || row.id !== id || !("value" in row))) throw new LocalStorageError("invalid-record");
          return receive(row?.value);
        }); },
        list: (collection, receive) => { key(collection); observe(store.index("by-collection").getAll(collection), rows => {
          if (!rows.every(row => row && row.collection === collection && idValid(row.id) && "value" in row)) throw new LocalStorageError("invalid-record");
          return receive(rows as LocalRecord[]);
        }); },
        add: (collection, id, value) => write(collection, id, value, true),
        put: (collection, id, value) => write(collection, id, value, false),
        remove: (collection, id) => { key(collection, id);
          if (mode !== "readwrite") throw new LocalStorageError("invalid-transaction");
          observe(store.delete([collection, id])); changed.add(collection);
        },
        result: value => { result = value; },
        abort: () => fail(new LocalStorageError("aborted")),
      };
      transaction.onabort = () => reject(failure ?? storageError(transaction.error, "aborted"));
      transaction.oncomplete = () => {
        for (const collection of changed) this.publish({ collection });
        resolve(result);
      };
      sync(() => work(port));
    });
  }

  subscribe(collection: string, listener: () => void): () => void {
    if (this.retired) throw new LocalStorageError("closed");
    if (!collectionValid(collection)) throw new LocalStorageError("invalid-record");
    const callbacks = observers.get(this.name) ?? new Set<(event: Change) => void>();
    observers.set(this.name, callbacks);
    const callback = (event: Change) => { if (event.collection === collection) listener(); };
    callbacks.add(callback);
    const stop = () => { callbacks.delete(callback); if (!callbacks.size) observers.delete(this.name); this.subscriptions.delete(stop); };
    this.subscriptions.add(stop); return stop;
  }

  private deliver(event: Change) {
    for (const listener of observers.get(this.name) ?? []) {
      try { listener(event); } catch { /* Consumer errors cannot undo a committed transaction. */ }
    }
  }
  private publish(event: Change) {
    this.deliver(event);
    try { this.channel?.postMessage(event); } catch { /* Notifications are not the durability receipt. */ }
  }
  private startChannel() {
    try {
      const make = this.options.channelFactory === undefined
        ? typeof window !== "undefined" && typeof BroadcastChannel !== "undefined" ? (name: string) => new BroadcastChannel(name) : null
        : this.options.channelFactory;
      if (!make) return;
      this.channel = make(this.name);
      this.channel.addEventListener("message", event => {
        const value: unknown = (event as MessageEvent).data;
        if (value && typeof value === "object" && "collection" in value && typeof value.collection === "string" && collectionValid(value.collection)) {
          this.deliver({ collection: value.collection });
        }
      });
    } catch { /* Reads remain fresh; browsers without a channel need explicit refresh. */ }
  }

  /** Terminal, graceful close. In-flight native transactions may still commit. No data deletion. */
  close(): void {
    this.retired = true;
    this.cancelOpen?.(); this.cancelOpen = undefined;
    this.database?.close(); this.database = undefined;
    for (const stop of [...this.subscriptions]) stop();
    this.channel?.close(); this.channel = undefined;
  }
}
