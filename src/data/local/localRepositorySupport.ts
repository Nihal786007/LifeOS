import { LocalWorkspaceDatabase } from "./localWorkspaceDatabase.ts";
import type { LocalRecord, LocalTransaction } from "./localWorkspaceDatabase.ts";
import { workspaceKey } from "../../workspace/workspaceIdentity.ts";
import { LocalStorageError, storageError } from "./localStorageError.ts";
import { check, copy } from "./localRecordValidation.ts";

interface OwnedValue<T> { version: 1; owner: string; order: number; record: T }
export interface OrderedRecord<T> { key: string; order: number; record: T }

/** Per-entity rows, not a cross-domain JSON snapshot. Domain validators are mandatory. */
export class LocalOrderedCollection<T> {
  readonly database: LocalWorkspaceDatabase;
  readonly name: string;
  private readonly validate: (rows: T[]) => void;
  private readonly id?: (record: T) => string;
  constructor(database: LocalWorkspaceDatabase, name: string,
    validate: (rows: T[]) => void, id?: (record: T) => string) {
    this.database = database; this.name = name; this.validate = validate; this.id = id;
  }
  readIn<R>(tx: LocalTransaction<R>, receive: (rows: OrderedRecord<T>[]) => void) {
    tx.list(this.name, raw => {
      const owner = workspaceKey(this.database.identity); const orders = new Set<number>();
      const rows = raw.map((row: LocalRecord) => {
        const value = row.value as OwnedValue<T>;
        check(value && value.version === 1 && value.owner === owner && Number.isSafeInteger(value.order) && value.order >= 0 && !orders.has(value.order));
        orders.add(value.order); return { key: row.id, order: value.order, record: value.record };
      }).sort((a, b) => a.order - b.order);
      this.validate(rows.map(row => row.record));
      if (this.id) check(rows.every(row => row.key === this.id!(row.record)));
      receive(rows);
    });
  }
  valuesIn<R>(tx: LocalTransaction<R>, receive: (rows: T[]) => void) { this.readIn(tx, rows => receive(rows.map(row => row.record))); }
  putIn<R>(tx: LocalTransaction<R>, key: string, record: T, order: number, add = false) {
    const value: OwnedValue<T> = { version: 1, owner: workspaceKey(this.database.identity), order, record };
    if (add) tx.add(this.name, key, value); else tx.put(this.name, key, value);
  }
  replaceIn<R>(tx: LocalTransaction<R>, rows: T[], finish: () => void = () => undefined) {
    this.validate(rows);
    this.readIn(tx, existing => {
      for (const row of existing) tx.remove(this.name, row.key);
      rows.forEach((record, index) => this.putIn(tx, this.id ? this.id(record) : `h:${index}`, record, index, true));
      finish();
    });
  }
  read(): Promise<T[]> { return this.database.transaction<T[]>("readonly", tx => this.valuesIn(tx, rows => tx.result(rows))); }
}

/** Serializes a port's writes; the database independently serializes native transactions. */
export class LocalRepositoryScope {
  private tail = Promise.resolve();
  private failure: LocalStorageError | null = null;
  private retired = false;
  private readonly listeners = new Set<() => void>();
  private readonly stops: (() => void)[];
  readonly database: LocalWorkspaceDatabase;
  constructor(database: LocalWorkspaceDatabase, names: readonly string[]) {
    this.database = database;
    this.stops = names.map(name => database.subscribe(name, () => this.notify()));
  }
  assertCurrent() { if (this.retired) throw new LocalStorageError("closed"); }
  run<T>(work: () => Promise<T>): Promise<T> {
    this.assertCurrent();
    const operation = this.tail.then(() => { this.assertCurrent(); return work(); }).then(value => {
      this.failure = null; this.notify(); return value;
    }, error => { this.failure = storageError(error, "transaction-failed"); this.notify(); throw this.failure; });
    this.tail = operation.then(() => undefined, () => undefined); return operation;
  }
  async flush() { await this.tail; this.assertCurrent(); if (this.failure) throw this.failure; }
  async read<T>(read: () => Promise<T>) {
    await this.tail; this.assertCurrent();
    if (this.failure && this.failure.code !== "revision-conflict" && this.failure.code !== "authority-mismatch") throw this.failure;
    const value = await read(); this.assertCurrent(); return copy(value);
  }
  acknowledgeRevisionConflict() {
    if (this.failure?.code === "revision-conflict" || this.failure?.code === "authority-mismatch") this.failure = null;
  }
  watch<T>(read: () => Promise<T>, receive: (value: T) => void, failed: (error: LocalStorageError) => void) {
    this.assertCurrent(); let active = true; let generation = 0;
    const refresh = () => { const ticket = ++generation;
      void this.read(read).then(value => { if (active && !this.retired && ticket === generation) { try { receive(value); } catch { /* Observer-owned failure. */ } } },
        error => { if (active && !this.retired && ticket === generation) { try { failed(storageError(error, "transaction-failed")); } catch { /* Observer-owned failure. */ } } });
    };
    this.listeners.add(refresh); refresh();
    return () => { active = false; generation++; this.listeners.delete(refresh); };
  }
  private notify() { if (!this.retired) for (const listener of [...this.listeners]) { try { listener(); } catch { /* Observer-owned failure. */ } } }
  dispose() { this.retired = true; for (const stop of this.stops) stop(); this.listeners.clear(); }
}
