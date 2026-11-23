import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { act, createElement, StrictMode, useLayoutEffect } from "react";
import type { ComponentType, ReactNode } from "react";
import { JSDOM } from "jsdom";
import ts from "typescript";
import type { DataServices } from "../../src/data/DataServicesContext";
import type { WorkspaceIdentity } from "../../src/workspace/workspaceIdentity";
import type { WorkspaceScope } from "../../src/workspace/workspaceContext";
import type { Task, Capture, UserProfile } from "../../src/shared/types";
import type { PlanningRepositoryState } from "../../src/data/planning/asyncPlanningRepository";
import type { HabitState } from "../../src/shared/habits";
import type { ExecutionRecord } from "../../src/shared/execution";
import type { AtlasMemoryItem } from "../../src/atlas/memory/types";
import { createDefaultNotificationState } from "../../src/data/notifications/localStorageNotificationStateRepository.ts";
import { ExecutionHistoryService } from "../../src/services/ExecutionHistoryService.ts";

export function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}
function cell<T>(initial: T) {
  let value = structuredClone(initial);
  const listeners = new Set<(value: T) => void>();
  const retired: ((value: T) => void)[] = [];
  let writes = 0;
  return {
    read: () => structuredClone(value),
    write: (next: T) => { writes++; value = structuredClone(next); for (const listener of listeners) listener(structuredClone(value)); },
    subscribe: (listener: (next: T) => void) => { listeners.add(listener); return () => { listeners.delete(listener); retired.push(listener); }; },
    emitRetired: (next: T) => { for (const listener of retired) listener(structuredClone(next)); },
    writes: () => writes,
    subscriptions: () => listeners.size,
  };
}
const time = "2026-01-01T00:00:00.000Z";
export function syntheticServices(label: string, xp = 0) {
  const tasks = cell<Task[]>([{ id: 1, title: `${label} task`, completed: false, priority: "high", createdAt: time }]);
  const planning = cell<PlanningRepositoryState>({ lifeGoals: [{ id: 10, title: `${label} goal`, progress: 0,
    completed: false, startDate: "2026-01-01", createdAt: time }], monthlyOutcomes: [], weeklyFocuses: [] });
  const habits = cell<HabitState>({ habits: [], completions: [] });
  const captures = cell<Capture[]>([{ id: 20, text: `${label} capture`, createdAt: time }]);
  const profile = cell<UserProfile>({ name: label, occupation: "Synthetic", timezone: "UTC", theme: "light",
    atlasPersonality: "Professional", level: 1, xp: 0 });
  const history = cell<ExecutionRecord[]>(xp ? [{ id: 30, type: "system", entityId: 1, title: `${label} history`, createdAt: time, xpAwarded: xp }] : []);
  const memory = cell<readonly AtlasMemoryItem[]>([]);
  const notifications = cell(createDefaultNotificationState());
  const gates: { tasks?: ReturnType<typeof deferred>; history?: ReturnType<typeof deferred>; append?: ReturnType<typeof deferred>;
    captures?: ReturnType<typeof deferred>;
    failHistory?: boolean } = {};
  const noDurability = async () => { throw new Error("Synthetic memory only; persistence is not proven"); };
  const services: DataServices = {
    taskRepository: {
      initialize: async () => { await gates.tasks?.promise; return tasks.read(); }, readCurrent: async () => tasks.read(),
      replace: async rows => { tasks.write(rows); }, waitForPersistence: noDurability,
      subscribe: listener => tasks.subscribe(rows => listener({ type: "tasks", tasks: rows })),
    },
    planningRepository: { initialize: async () => planning.read(), replace: async rows => { planning.write(rows); },
      subscribe: listener => planning.subscribe(state => listener({ type: "planning", state })),
    },
    habitRepository: { initialize: async () => habits.read(), replace: async rows => { habits.write(rows); },
      subscribe: listener => habits.subscribe(state => listener({ type: "habits", state })),
    },
    executionHistoryRepository: {
      initialize: async phase => { phase?.("opening"); await gates.history?.promise;
        if (gates.failHistory) throw new Error("Synthetic hydration failure"); return history.read(); },
      readCurrent: async () => history.read(), waitForPersistence: noDurability,
      replace: async rows => { history.write(rows); return history.read(); },
      append: async rows => { const next = [...rows, ...history.read()]; await gates.append?.promise; history.write(next); return history.read(); },
      remove: async id => { history.write(history.read().filter(row => row.id !== id)); return history.read(); },
      clear: async () => { history.write([]); },
      subscribe: listener => history.subscribe(records => listener({ type: "history", records })),
    },
    captureRepository: { initialize: async () => { await gates.captures?.promise; return captures.read(); },
      insert: async row => { captures.write([row, ...captures.read()]); },
      delete: async id => { captures.write(captures.read().filter(row => row.id !== id)); },
      subscribe: listener => captures.subscribe(rows => listener({ type: "captures", captures: rows })),
    },
    profileRepository: { initialize: async () => profile.read(), replace: async row => { profile.write(row); return profile.read(); },
      subscribe: listener => profile.subscribe(row => listener({ type: "profile", profile: row })),
    },
    atlasMemoryRepository: { initialize: async () => memory.read(), getPersistenceState: () => ({ phase: "hydrated", error: null }),
      load: memory.read, save: memory.write, clear: () => memory.write([]), subscribe: listener => memory.subscribe(listener),
    },
    notificationStateRepository: { initialize: async () => notifications.read(), getPersistenceState: () => ({ phase: "hydrated", error: null }),
      load: notifications.read, save: notifications.write, clear: () => notifications.write(createDefaultNotificationState()),
      subscribe: listener => notifications.subscribe(listener),
    },
  };
  return { services, tasks, planning, habits, captures, profile, history, gates,
    writes: () => [tasks, planning, habits, captures, profile, history, memory, notifications].reduce((n, item) => n + item.writes(), 0) };
}

const sourceRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(import.meta.url);
/** Established Node/React/VM harness. All canonical providers and engines are real.
 * Only the unused legacy database factory is replaced with a throwing port.
 */
function loader() {
  const cache = new Map<string, { exports: Record<string, unknown> }>();
  function load(path: string): Record<string, unknown> {
    const cached = cache.get(path); if (cached) return cached.exports;
    const module = { exports: {} as Record<string, unknown> }; cache.set(path, module);
    const localRequire = (id: string): unknown => {
      if (!id.startsWith(".")) {
        if (/powersync|supabase/.test(id)) throw new Error("Live SDK rejected by synthetic harness");
        return require(id);
      }
      const absolute = resolve(dirname(path), id).replace(/\.tsx?$/, "");
      if (absolute === resolve(sourceRoot, "src/services/ExecutionHistoryService")) return { ExecutionHistoryService };
      if (absolute === resolve(sourceRoot, "src/data/database/createLifeOSPowerSyncDatabase")) {
        return { createLifeOSPowerSyncDatabase: () => { throw new Error("Legacy database factory must not be invoked"); } };
      }
      if (/[\\/]src[\\/](auth|connectors|data[\\/](account|cloud|database))[\\/]/.test(absolute)) {
        throw new Error("Live service import rejected by synthetic harness");
      }
      for (const candidate of [absolute + ".ts", absolute + ".tsx"]) if (existsSync(candidate)) return load(candidate);
      throw new Error(`Unresolved test module ${id}`);
    };
    const output = ts.transpileModule(readFileSync(path, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const sandbox = { module, exports: module.exports, require: localRequire, structuredClone, Date, Error, console,
      crypto: globalThis.crypto, queueMicrotask, setTimeout, clearTimeout };
    for (const name of ["window", "document", "HTMLElement"]) {
      Object.defineProperty(sandbox, name, { get: () => Reflect.get(globalThis, name) });
    }
    runInNewContext(output, sandbox);
    return module.exports;
  }
  return (path: string) => load(resolve(sourceRoot, path));
}

type Planning = ReturnType<typeof import("../../src/context/PlanningExecutionContext").usePlanningExecution>;
type App = ReturnType<typeof import("../../src/context/AppContext").useApp>;
type Habits = ReturnType<typeof import("../../src/context/habitExecutionContextValue").useHabitExecution>;
interface ProbeValue { scope: WorkspaceScope; planning: Planning; app: App; habits: Habits; tasks: Task[]; goals: string[]; xp: number }
export async function mountWorkspace(strict = false) {
  const dom = new JSDOM("<!doctype html><div id='root'></div>", { url: "https://synthetic.invalid" });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  let networkCalls = 0;
  const blocked = () => { networkCalls++; throw new Error("Network unavailable in synthetic proof"); };
  for (const [name, value] of Object.entries({ window: dom.window, document: dom.window.document,
    HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true, fetch: blocked })) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  for (const name of ["localStorage", "sessionStorage", "indexedDB"]) {
    Object.defineProperty(dom.window, name, { configurable: true, get: () => { throw new Error("Persistent storage unavailable"); } });
  }
  dom.window.fetch = blocked;
  const errors: unknown[][] = [];
  const oldError = console.error;
  console.error = (...args: unknown[]) => { errors.push(args); };
  const load = loader();
  const Providers = load("src/providers/CanonicalProviders.tsx").CanonicalProviders as ComponentType<{
    identity: WorkspaceIdentity; services: DataServices; children?: ReactNode;
  }>;
  const useScope = load("src/workspace/workspaceContext.ts").useWorkspace as () => WorkspaceScope;
  const useTasks = load("src/context/TaskContext.tsx").useTasks as typeof import("../../src/context/TaskContext").useTasks;
  const useGoals = load("src/context/LifeGoalsContext.tsx").useLifeGoals as typeof import("../../src/context/LifeGoalsContext").useLifeGoals;
  const usePlanning = load("src/context/PlanningExecutionContext.tsx").usePlanningExecution as () => Planning;
  const useApp = load("src/context/AppContext.tsx").useApp as () => App;
  const useHabits = load("src/context/habitExecutionContextValue.ts").useHabitExecution as () => Habits;
  const useXP = load("src/context/xpContextValue.ts").useXP as typeof import("../../src/context/xpContextValue").useXP;
  let current: ProbeValue | undefined;
  const renders: { key: string; titles: string[]; xp: number }[] = [];
  function Probe() {
    const value = { scope: useScope(), planning: usePlanning(), app: useApp(), habits: useHabits(),
      tasks: useTasks().tasks, goals: useGoals().lifeGoals.map(goal => goal.title), xp: useXP().totalXP };
    renders.push({ key: value.scope.key, titles: value.tasks.map(task => task.title), xp: value.xp });
    useLayoutEffect(() => { current = value; });
    return createElement("output", null, JSON.stringify({ key: value.scope.key, tasks: value.tasks, goals: value.goals, xp: value.xp }));
  }
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(dom.window.document.getElementById("root")!);
  let mounted = true;
  return {
    load, document: dom.window.document,
    errors, renders, networkCalls: () => networkCalls, text: () => dom.window.document.body.textContent ?? "",
    value: () => { if (!current) throw new Error("Canonical probe has not mounted"); return current; },
    render: async (identity: WorkspaceIdentity, services: DataServices, children?: ReactNode) => {
      await act(async () => { root.render(createElement(strict ? StrictMode : "div", null,
        createElement(Providers, { identity, services }, createElement(Probe), children))); });
    },
    flush: async <T,>(operation: () => T): Promise<Awaited<T>> => {
      let result!: Awaited<T>;
      await act(async () => { result = await operation(); });
      return result;
    },
    unmount: async () => { if (mounted) { await act(async () => root.unmount()); mounted = false; } },
    close: async () => {
      try { if (mounted) await act(async () => root.unmount()); }
      finally {
        console.error = oldError; dom.window.close();
        for (const [name, descriptor] of originals) {
          if (descriptor) Object.defineProperty(globalThis, name, descriptor); else Reflect.deleteProperty(globalThis, name);
        }
      }
    },
  };
}
