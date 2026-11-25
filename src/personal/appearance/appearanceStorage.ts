import { openLocalConnection } from "../../data/local/indexedDBConnection.ts";
import { LocalStorageError } from "../../data/local/localStorageError.ts";
import { defaultAppearance, normalizeAppearance } from "./appearancePreferences.ts";
import type { PersonalAppearance } from "./appearancePreferences.ts";

export const APPEARANCE_DATABASE = "lifeos-personal-appearance-v1";
const store = "preferences";
const key = "current";
export interface AppearanceSnapshot { revision: number; settings: PersonalAppearance }

async function openAppearance(factory: IDBFactory) {
  const { promise } = openLocalConnection({ factory, name: APPEARANCE_DATABASE, version: 1,
    upgrade(database, _transaction, oldVersion) {
      if (oldVersion !== 0) throw new LocalStorageError("schema-mismatch");
      database.createObjectStore(store);
    }, onRetired() {}, onUnexpectedClose() {},
  });
  const db = await promise;
  if (db.objectStoreNames.length === 1 && db.objectStoreNames.contains(store)) return db;
  db.close();
  throw new LocalStorageError("schema-mismatch");
}

export async function readOrSaveAppearance(factory: IDBFactory, write?: AppearanceSnapshot): Promise<AppearanceSnapshot> {
  const db = await openAppearance(factory);
  try {
    return await new Promise<AppearanceSnapshot>((resolve, reject) => {
      const transaction = db.transaction(store, write ? "readwrite" : "readonly");
      const target = transaction.objectStore(store);
      const request = target.get(key);
      let result: AppearanceSnapshot;
      let error: unknown;
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => reject(error ?? transaction.error);
      request.onsuccess = () => {
        try {
          const raw: unknown = request.result;
          if (raw === undefined) result = { revision: 0, settings: defaultAppearance() };
          else {
            const value = raw as { version?: number; revision?: number; settings?: unknown } | null;
            if (!value || value.version !== 1 || typeof value.revision !== "number" ||
                !Number.isSafeInteger(value.revision) || value.revision < 1 || !value.settings || target.keyPath !== null) {
              throw new LocalStorageError("schema-mismatch");
            }
            result = { revision: value.revision, settings: normalizeAppearance(value.settings) };
          }
          if (write) {
            if (write.revision !== result.revision || result.revision >= Number.MAX_SAFE_INTEGER) throw new LocalStorageError("revision-conflict");
            result = { revision: result.revision + 1, settings: normalizeAppearance(write.settings) };
            target.put({ version: 1, ...result }, key);
          }
        } catch (failure) {
          error = failure;
          transaction.abort();
        }
      };
    });
  } finally { db.close(); }
}

/** Device metadata lives beside appearance settings without changing their revision. */
export async function claimFirstOpening(factory: IDBFactory): Promise<boolean> {
  const db = await openAppearance(factory);
  try {
    return await new Promise<boolean>((resolve, reject) => {
      const transaction = db.transaction(store, "readwrite");
      const target = transaction.objectStore(store);
      const request = target.get("opening-seen");
      let first = false;
      request.onsuccess = () => {
        first = request.result === undefined;
        if (first) target.put(1, "opening-seen");
      };
      transaction.oncomplete = () => resolve(first);
      transaction.onabort = () => reject(transaction.error ?? new LocalStorageError("aborted"));
    });
  } finally { db.close(); }
}
