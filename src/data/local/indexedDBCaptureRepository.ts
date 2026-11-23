import type { Capture } from "../../shared/types";
import type { AsyncCaptureRepository, CaptureRepositoryEvent } from "../captures/asyncCaptureRepository";
import { LocalWorkspaceDatabase } from "./localWorkspaceDatabase.ts";
import type { LocalRecord } from "./localWorkspaceDatabase.ts";
import { LocalStorageError, storageError } from "./localStorageError.ts";

interface CaptureValue { version: 1; order: number; capture: Capture }
const COLLECTION = "captures";

function captureCopy(value: unknown): Capture {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new LocalStorageError("invalid-record");
  const row = value as Record<string, unknown>;
  if (!Number.isSafeInteger(row.id) || (row.id as number) < 0 || typeof row.text !== "string" || typeof row.createdAt !== "string") {
    throw new LocalStorageError("invalid-record");
  }
  try { return structuredClone(value) as Capture; }
  catch { throw new LocalStorageError("invalid-record"); }
}
function decode(rows: LocalRecord[]): CaptureValue[] {
  const orders = new Set<number>();
  return rows.map(row => {
    const value = row.value as Partial<CaptureValue> | null;
    if (!value || typeof value !== "object" || Array.isArray(value) || value.version !== 1 || !Number.isSafeInteger(value.order) || value.order! < 0 || orders.has(value.order!)) {
      throw new LocalStorageError("invalid-record");
    }
    const capture = captureCopy(value.capture);
    if (String(capture.id) !== row.id) throw new LocalStorageError("invalid-record");
    orders.add(value.order!);
    return { version: 1, order: value.order!, capture };
  });
}

/** One canonical port only. No UI wiring, migration, full DataServices bundle or cloud path. */
export class IndexedDBCaptureRepository implements AsyncCaptureRepository {
  private readonly database: LocalWorkspaceDatabase;
  private readonly listeners = new Set<(event: CaptureRepositoryEvent) => void>();
  private stop?: () => void;
  private disposed = false;
  private revision = 0;

  constructor(database: LocalWorkspaceDatabase) { this.database = database; }
  private assertCurrent() { if (this.disposed) throw new LocalStorageError("closed"); }
  private async ready() {
    this.assertCurrent(); await this.database.open(); this.assertCurrent();
    this.stop ??= this.database.subscribe(COLLECTION, () => { void this.refresh(); });
  }
  async initialize(onPhase?: (phase: "opening" | "migration") => void): Promise<Capture[]> {
    this.assertCurrent(); onPhase?.("opening"); await this.ready();
    const rows = await this.read(); this.assertCurrent(); return rows;
  }
  private read(): Promise<Capture[]> {
    return this.database.transaction<Capture[]>("readonly", transaction => {
      transaction.list(COLLECTION, rows => {
        transaction.result(decode(rows).sort((a, b) => b.order - a.order).map(row => row.capture));
      });
    });
  }
  async insert(capture: Capture): Promise<void> {
    this.assertCurrent(); const copy = captureCopy(capture); await this.ready(); this.assertCurrent();
    await this.database.transaction<void>("readwrite", transaction => {
      transaction.list(COLLECTION, rows => {
        const values = decode(rows);
        const order = values.reduce((max, row) => Math.max(max, row.order), -1) + 1;
        if (!Number.isSafeInteger(order)) throw new LocalStorageError("invalid-record");
        transaction.add(COLLECTION, String(copy.id), { version: 1, order, capture: copy } satisfies CaptureValue);
      });
    });
  }
  async delete(id: number): Promise<void> {
    this.assertCurrent();
    if (!Number.isSafeInteger(id) || id < 0) throw new LocalStorageError("invalid-record");
    await this.ready(); this.assertCurrent();
    await this.database.transaction<void>("readwrite", transaction => {
      transaction.get(COLLECTION, String(id), value => {
        if (value === undefined) return;
        decode([{ collection: COLLECTION, id: String(id), value }]);
        transaction.remove(COLLECTION, String(id));
      });
    });
  }
  subscribe(listener: (event: CaptureRepositoryEvent) => void): () => void {
    this.assertCurrent(); this.listeners.add(listener);
    void this.ready().then(() => this.refresh()).catch(error => {
      if (!this.disposed && this.listeners.has(listener)) {
        try { listener({ type: "error", error: storageError(error, "transaction-failed") }); } catch { /* Observer-owned failure. */ }
      }
    });
    return () => { this.listeners.delete(listener); };
  }
  private async refresh() {
    if (!this.listeners.size) return;
    const revision = ++this.revision;
    try {
      const captures = await this.read();
      if (this.disposed || revision !== this.revision) return;
      this.emit({ type: "captures", captures });
    } catch (error) {
      if (!this.disposed && revision === this.revision) this.emit({ type: "error", error: storageError(error, "transaction-failed") });
    }
  }
  private emit(event: CaptureRepositoryEvent) {
    for (const listener of this.listeners) {
      try { listener(structuredCloneEvent(event)); } catch { /* An observer cannot reverse persistence. */ }
    }
  }
  /** Retire this port only. The workspace owner closes its shared database separately. */
  dispose() {
    this.disposed = true; this.revision++; this.stop?.(); this.stop = undefined; this.listeners.clear();
  }
}

function structuredCloneEvent(event: CaptureRepositoryEvent): CaptureRepositoryEvent {
  return event.type === "captures" ? { type: "captures", captures: structuredClone(event.captures) } : event;
}
