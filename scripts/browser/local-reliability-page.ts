import { createLocalDataServices } from "../../src/data/local/createLocalDataServices.ts";
import { localDatabaseName } from "../../src/data/local/localWorkspaceDatabase.ts";
import { localWorkspaceIdentity, workspaceKey } from "../../src/workspace/workspaceIdentity.ts";

const a = localWorkspaceIdentity("ba000000-0000-4000-8000-000000000001");
const b = localWorkspaceIdentity("ba000000-0000-4000-8000-000000000002");
const bundle = createLocalDataServices(a);
const { taskRepository: tasks, habitRepository: habits, executionHistoryRepository: history } = bundle.services;
const scope = { key: workspaceKey(a), assertCurrent() {} };
const at = "2026-11-23T08:00:00.000Z";
const later = "2026-11-23T08:10:00.000Z";
const focusId = "ba000000-0000-4000-8000-000000000003";
const taskCommand = { taskId: 4, operationId: "ba000000-0000-4000-8000-000000000004", completed: true };
const habitCommand = { habitId: 8, date: "2026-11-23", completed: true };
let selected: Awaited<ReturnType<typeof tasks.readCurrent>> | undefined;

function version3() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(localDatabaseName(a), 3);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore("metadata", { keyPath: "key" }).add({ key: "workspace", owner: scope.key, version: 3 });
      const rows = db.createObjectStore("records", { keyPath: ["collection", "id"] });
      rows.createIndex("by-collection", "collection");
      rows.createIndex("by-domain-order", ["collection", "value.order"]);
      for (const domain of ["tasks", "planning", "history"]) rows.add({
        collection: "local-revisions", id: domain, value: { version: 1, owner: scope.key, revision: 1, domain },
      });
      rows.add({ collection: "tasks", id: "4", value: { version: 1, owner: scope.key, order: 0,
        record: { id: 4, title: "Synthetic original task", priority: "high", completed: false, createdAt: at } } });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function code(error: unknown) {
  if (error && typeof error === "object" && "code" in error) return error.code;
  throw error;
}

Object.assign(globalThis, { pilot: {
  async upgrade() {
    const older = await version3();
    let blocked;
    try { await bundle.initialize(); } catch (error) { blocked = code(error); }
    older.close();
    await bundle.initialize();
    const dbs = await indexedDB.databases();
    return { blocked, version: dbs.find(row => row.name === localDatabaseName(a))?.version,
      title: (await tasks.readCurrent())[0].title };
  },
  async selectTask() { selected = await tasks.readCurrent(); return selected[0].title; },
  async replaceTask(title: string) {
    if (!selected) throw Error("Select first");
    try {
      await tasks.replace(selected.map(row => ({ ...row, title })), tasks.revision!.authorityOf(selected));
      return "saved";
    } catch (error) { return code(error); }
  },
  async state() {
    const rows = await history.readCurrent();
    return { task: (await tasks.readCurrent())[0], completions: (await habits.initialize()).completions.length,
      types: rows.map(row => row.metadata?.eventKind ?? row.type),
      xp: rows.reduce((sum, row) => sum + row.xpAwarded, 0) };
  },
  async focusStart() { return (await bundle.focus.start(4, focusId, at, scope)).session.status; },
  async focusAbort() {
    const current = await bundle.focus.read(scope);
    if (!current) throw Error("Missing session");
    const add = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function (value, key) {
      const request = add.call(this, value, key);
      if (value?.collection === "execution-history") request.addEventListener("success", () => this.transaction.abort());
      return request;
    };
    try { await bundle.focus.transition(current, { kind: "complete", confirmedMs: 60_000 }, later, scope); }
    catch (error) { return code(error); }
    finally { IDBObjectStore.prototype.add = add; }
    throw Error("Expected abort");
  },
  async focusFinish() {
    const current = await bundle.focus.read(scope);
    if (!current) throw Error("Missing session");
    const transaction = bundle.database.transaction;
    bundle.database.transaction = async (mode, work) => {
      await transaction.call(bundle.database, mode, work);
      throw Error("Synthetic lost acknowledgement after native commit");
    };
    try { return (await bundle.focus.transition(current, { kind: "complete", confirmedMs: 60_000 }, later, scope)) as unknown; }
    finally { bundle.database.transaction = transaction; }
  },
  async focusRecover() {
    const active = await bundle.focus.read(scope);
    const receipts = await bundle.focus.readFinalizations(scope);
    return { active: active?.session.status ?? null, receipts: receipts.length, duration: receipts[0]?.event?.metadata?.durationMs };
  },
  async seedHabit() {
    const state = await habits.initialize();
    await habits.replace({ habits: [{ id: 8, name: "Synthetic habit", activeDays: ["monday"], startDate: "2026-11-01",
      archived: false, createdAt: at, updatedAt: at }], completions: [] }, habits.revision!.authorityOf(state));
  },
  async habit() {
    const selected = await habits.initialize();
    return habits.executeLocal!(habitCommand, habits.revision!.authorityOf(selected)!, scope).catch(code);
  },
  async task() { return (await tasks.execution!.execute(taskCommand, scope)).status; },
  async isolation() {
    const other = createLocalDataServices(b);
    try {
      const otherScope = { ...scope, key: workspaceKey(b) };
      return { tasks: (await other.services.taskRepository.readCurrent()).length,
        history: (await other.services.executionHistoryRepository.readCurrent()).length,
        receipts: (await other.focus.readFinalizations(otherScope)).length };
    } finally { other.close(); }
  },
} });
