import { createLocalDataServices } from "../../src/data/local/createLocalDataServices.ts";
import { localDatabaseName } from "../../src/data/local/localWorkspaceDatabase.ts";
import { localWorkspaceIdentity, workspaceKey } from "../../src/workspace/workspaceIdentity.ts";
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { CanonicalProviders } from "../../src/providers/CanonicalProviders.tsx";
import { LocalFocusApplication } from "../../src/focus/LocalFocusApplication.tsx";
import { AtlasAIOrchestrator } from "../../src/atlas/orchestration/AtlasAIOrchestrator.ts";
import { ARCHIVE_PRIVACY_NOTICE, MAX_ARCHIVE_BYTES, archiveDownload, exportWorkspaceArchive } from "../../src/data/recovery/workspaceArchive.ts";
import { restoreWorkspaceCandidate } from "../../src/data/recovery/restoreWorkspaceCandidate.ts";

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
let restoreResult: unknown;

const controls = document.createElement("section");
const notice = document.createElement("p");
notice.textContent = ARCHIVE_PRIVACY_NOTICE;
const download = document.createElement("button");
download.id = "backup-download";
download.textContent = "Download synthetic workspace";
download.onclick = async () => {
  const url = URL.createObjectURL(archiveDownload(await exportWorkspaceArchive(bundle.database, scope)));
  const file = document.createElement("a");
  file.href = url;
  file.download = "lifeos-synthetic.json";
  file.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 5_000);
};
const input = document.createElement("input");
input.id = "backup-file";
input.type = "file";
input.accept = "application/json";
input.setAttribute("aria-label", "Synthetic backup archive");
input.onchange = async () => {
  try {
    const file = input.files?.[0];
    if (!file) return;
    if (file.size > MAX_ARCHIVE_BYTES) throw Error("Archive exceeds the size limit");
    restoreResult = await restoreWorkspaceCandidate(await file.text(), scope);
  } catch { restoreResult = "rejected"; }
};
controls.append(notice, download, input);
document.body.append(controls);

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
  async parent() {
    const planning = bundle.services.planningRepository;
    const before = await planning.initialize();
    await planning.replace({ ...before, lifeGoals: [{ id: 1, title: "Synthetic goal", progress: 0, completed: false,
      createdAt: at, startDate: "2026-11-01" }],
      monthlyOutcomes: [{ id: 2, goalId: 1, title: "Synthetic month", progress: 0, completed: false, month: 11, year: 2026, createdAt: at }],
      weeklyFocuses: [{ id: 3, monthlyTargetId: 2, title: "Synthetic week", progress: 0, completed: false, week: 4, createdAt: at }],
    }, planning.revision!.authorityOf(before));
    const oldTasks = await tasks.readCurrent();
    await tasks.replace([...oldTasks, { id: 7, title: "Synthetic linked task", weeklyTargetId: 3,
      priority: "high", completed: false, createdAt: at },
      { id: 9, title: "Synthetic Focus task", priority: "low", completed: false, createdAt: at }],
    tasks.revision!.authorityOf(oldTasks));
    const selected = { operationId: "ba000000-0000-4000-8000-000000000005", parent: "goal" as const,
      action: "complete" as const, id: 1, tasks: tasks.revision!.authorityOf(await tasks.readCurrent())!,
      planning: planning.revision!.authorityOf(await planning.initialize())! };
    const first = await tasks.execution!.executeParent!(selected, scope);
    const repeat = await tasks.execution!.executeParent!(selected, scope);
    const rows = await tasks.readCurrent();
    return { first: first.status, repeat: repeat.status, linked: rows.find(row => row.id === 7)?.completed,
      standalone: rows.find(row => row.id === 9)?.completed,
      events: (await history.readCurrent()).filter(row => row.type === "life_goal_completed").length };
  },
  mountFocus() {
    const target = document.createElement("div");
    document.body.append(target);
    const orchestrator = new AtlasAIOrchestrator({ generate() { throw Error("Synthetic browser harness forbids AI requests"); } } as never);
    const screen = createElement(LocalFocusApplication, { orchestrator, focus: bundle.focus, onContinue() {}, onExit() {} });
    createRoot(target).render(createElement(CanonicalProviders, { identity: a, services: bundle.services, children: screen }));
  },
  restoreResult() { return restoreResult ?? null; },
  async inspectArchive() {
    return JSON.parse(await exportWorkspaceArchive(bundle.database, scope)).data;
  },
  async inspectCandidate(id: string) {
    const identity = localWorkspaceIdentity(id);
    const candidate = createLocalDataServices(identity);
    try {
      await candidate.initialize();
      const records = await candidate.services.executionHistoryRepository.readCurrent();
      const plan = await candidate.services.planningRepository.initialize();
      return {
        taskIds: (await candidate.services.taskRepository.readCurrent()).map(row => row.id),
        completedGoals: plan.lifeGoals.filter(goal => goal.completed).length,
        focusCount: records.filter(row => row.metadata?.eventKind === "focus_session_completed").length,
        xp: records.reduce((sum, row) => sum + row.xpAwarded, 0),
        completions: (await candidate.services.habitRepository.initialize()).completions.length,
        sourceReceiptTrust: (await candidate.focus.readFinalizations({ ...scope, key: workspaceKey(identity) })).length,
      };
    } finally { candidate.close(); }
  },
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
