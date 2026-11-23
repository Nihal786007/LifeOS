import { LocalStorageError, storageError } from "./localStorageError.ts";
import type { LocalStorageErrorCode } from "./localStorageError.ts";

export interface OpenLocalConnectionOptions {
  factory: IDBFactory;
  name: string;
  version: number;
  upgrade(database: IDBDatabase, transaction: IDBTransaction, oldVersion: number, fail: (error: unknown) => void): void;
  onRetired(): void;
  onUnexpectedClose(): void;
  timeoutMs?: number;
}

/** Trusted low-level opener. Upgrade work is synchronous, never application data import. */
export function openLocalConnection(options: OpenLocalConnectionOptions): {
  promise: Promise<IDBDatabase>; cancel(): void;
} {
  let cancel: () => void = () => undefined;
  const promise = new Promise<IDBDatabase>((resolve, reject) => {
    let settled = false;
    let abandoned = false;
    let upgradeFailure: LocalStorageError | undefined;
    let request: IDBOpenDBRequest;
    const finishError = (error: unknown, fallback: LocalStorageErrorCode) => {
      if (settled) return;
      settled = true; abandoned = true; clearTimeout(timer);
      try { request?.transaction?.abort(); } catch { /* Already terminal, or still blocked. */ }
      reject(storageError(error, fallback));
    };
    const timer = setTimeout(() => finishError(new LocalStorageError("open-timeout"), "open-timeout"), options.timeoutMs ?? 10_000);
    cancel = () => finishError(new LocalStorageError("closed"), "closed");
    try { request = options.factory.open(options.name, options.version); }
    catch (error) { finishError(error, "unavailable"); return; }
    request.onblocked = () => finishError(new LocalStorageError("blocked"), "blocked");
    request.onerror = () => finishError(upgradeFailure ?? request.error, "unavailable");
    request.onupgradeneeded = event => {
      const transaction = request.transaction;
      if (!transaction) { finishError(new LocalStorageError("schema-mismatch"), "schema-mismatch"); return; }
      if (abandoned) { try { transaction.abort(); } catch { /* Already terminal. */ } return; }
      try {
        const result: unknown = options.upgrade(request.result, transaction, event.oldVersion, error => {
          upgradeFailure = storageError(error, "schema-mismatch");
          try { transaction.abort(); } catch { /* Already terminal. */ }
        });
        if (result && typeof result === "object" && "then" in result) {
          void Promise.resolve(result).catch(() => undefined);
          throw new LocalStorageError("invalid-transaction");
        }
      }
      catch (error) {
        upgradeFailure = storageError(error, "schema-mismatch");
        try { transaction.abort(); } catch { /* An upgrade may already have aborted itself. */ }
      }
    };
    request.onsuccess = () => {
      const database = request.result;
      if (abandoned) { database.close(); return; }
      settled = true; clearTimeout(timer);
      database.onversionchange = () => { database.close(); options.onRetired(); };
      database.onclose = () => options.onUnexpectedClose();
      resolve(database);
    };
  });
  return { promise, cancel: () => cancel() };
}
