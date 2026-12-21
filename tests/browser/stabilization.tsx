import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import TaskModal from "../../src/components/planning/TaskModal";
import MonthlyTargetModal from "../../src/components/planning/MonthlyTargetModal";
import MonthlyHabitCalendar from "../../src/components/habits/MonthlyHabitCalendar";
import { DataServicesProvider, type DataServices } from "../../src/data/DataServicesContext";
import { HabitProvider } from "../../src/context/HabitContext";
import { HabitExecutionProvider } from "../../src/context/HabitExecutionContext";
import { LifeGoalsProvider } from "../../src/context/LifeGoalsContext";
import { MonthlyPlanningProvider } from "../../src/context/MonthlyPlanningContext";
import { PlanningExecutionProvider } from "../../src/context/PlanningExecutionContext";
import { PlanningStateProvider } from "../../src/context/PlanningStateContext";
import { TaskProvider } from "../../src/context/TaskContext";
import { WeeklyPlanningProvider } from "../../src/context/WeeklyPlanningContext";
import type { HabitDefinition, HabitState } from "../../src/shared/habits";
import type { Task } from "../../src/shared/types";

const day = "2026-01-12";
const timestamp = `${day}T09:00:00.000Z`;
const habit = (id: number, name: string): HabitDefinition => ({
  id, name, activeDays: ["monday"], startDate: day, archived: false,
  createdAt: timestamp, updatedAt: timestamp,
});
const first = habit(1, "Synthetic reading");
const second = habit(2, "Synthetic exercises");

type FixtureServices = Pick<DataServices, "taskRepository" | "planningRepository" | "habitRepository" | "executionHistoryRepository">;
const noop = () => undefined;
const unneeded = (): never => { throw new Error("Unexpected fixture service access"); };
let emitHabits: (state: HabitState) => void = unneeded;
const services: FixtureServices = {
  taskRepository: { initialize: async () => [], readCurrent: async () => [], waitForPersistence: async () => {}, replace: unneeded, subscribe: () => noop },
  planningRepository: {
    initialize: async () => ({
      lifeGoals: [
        { id: 11, title: "Synthetic goal A", progress: 0, completed: false, startDate: day, createdAt: timestamp },
        { id: 12, title: "Synthetic goal B", progress: 0, completed: false, startDate: day, createdAt: timestamp },
      ],
      monthlyOutcomes: [], weeklyFocuses: [],
    }),
    replace: unneeded, subscribe: () => noop,
  },
  habitRepository: {
    initialize: async () => ({ habits: [first, second], completions: [] }),
    replace: unneeded,
    subscribe: (listener) => {
      emitHabits = (state) => listener({ type: "habits", state });
      return () => { emitHabits = unneeded; };
    },
  },
  executionHistoryRepository: {
    initialize: async () => [], readCurrent: async () => [], waitForPersistence: async () => {},
    replace: unneeded, append: unneeded, remove: unneeded, clear: unneeded, subscribe: () => noop,
  },
};
const fixtureServices: DataServices = {
  ...services,
  get profileRepository() { return unneeded(); },
  get captureRepository() { return unneeded(); },
  get atlasMemoryRepository() { return unneeded(); },
  get notificationStateRepository() { return unneeded(); },
};

export function Providers({ children }: { children: ReactNode }) {
  return <DataServicesProvider services={fixtureServices}>
    <TaskProvider><PlanningStateProvider><LifeGoalsProvider><MonthlyPlanningProvider><WeeklyPlanningProvider>
      <PlanningExecutionProvider><HabitProvider><HabitExecutionProvider>
        {children}
      </HabitExecutionProvider></HabitProvider></PlanningExecutionProvider>
    </WeeklyPlanningProvider></MonthlyPlanningProvider></LifeGoalsProvider></PlanningStateProvider></TaskProvider>
  </DataServicesProvider>;
}

function required<T extends Element>(selector: string) {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Missing ${selector}`);
  return element;
}

function equal(actual: unknown, expected: unknown) {
  if (actual !== expected) throw new Error(`Expected ${String(expected)}, got ${String(actual)}`);
}

const titleField = () => required<HTMLInputElement>('input[placeholder="What needs to be done?"]');
const monthlySelect = () => required<HTMLSelectElement>('[role="dialog"] select');
const selectedHabit = () => required<HTMLButtonElement>('button.bg-cyan-400\\/10').textContent?.trim();
const labels = () => [...document.querySelectorAll("button")];
const root = createRoot(required("#fixtures"));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const render = (child: ReactNode) => act(async () => { root.render(<Providers>{child}</Providers>); });

async function run() {
  const task: Task = { id: 1, title: "Synthetic draft", completed: false, priority: "high", createdAt: timestamp };
  const taskModal = (open: boolean, item?: Task) => <TaskModal open={open} onClose={noop} task={item} defaultDueDate={day} />;
  await render(taskModal(true));
  equal(titleField().value, "");
  equal(required<HTMLInputElement>('input[type="date"]').value, day);
  await act(async () => { labels().find(button => button.textContent?.trim() === "Create Task")?.click(); });
  equal(document.body.textContent?.includes("Task title cannot be empty."), true);
  await render(taskModal(true, task));
  equal(titleField().value, task.title);
  equal(required<HTMLInputElement>('input[type="date"]').value, "");
  equal(document.body.textContent?.includes("Task title cannot be empty."), false);
  await render(taskModal(true, { ...task, title: "Updated synthetic draft", dueDate: day }));
  equal(titleField().value, "Updated synthetic draft");
  await render(taskModal(false));
  await render(taskModal(true));
  equal(titleField().value, "");
  equal(required<HTMLInputElement>('input[type="date"]').value, day);

  const monthly = (open: boolean, lockedGoalId?: number) =>
    <MonthlyTargetModal open={open} onClose={noop} month={1} year={2026} lockedGoalId={lockedGoalId} />;
  await render(monthly(true));
  await act(async () => {
    monthlySelect().value = "11";
    monthlySelect().dispatchEvent(new Event("change", { bubbles: true }));
  });
  equal(monthlySelect().value, "11");
  await render(monthly(true));
  equal(monthlySelect().value, "11");
  await render(monthly(true, 12));
  equal(document.querySelector('[role="dialog"] select'), null);
  equal(document.querySelector('[role="dialog"]')?.textContent?.includes("Synthetic goal B"), true);
  await render(monthly(true));
  equal(monthlySelect().value, "");
  await render(monthly(false));
  await render(monthly(true));
  equal(monthlySelect().value, "");

  await render(<MonthlyHabitCalendar />);
  equal(selectedHabit(), first.name);
  await act(async () => { labels().find(button => button.textContent?.trim() === second.name)?.click(); });
  equal(selectedHabit(), second.name);
  await act(async () => { emitHabits({ habits: [first, { ...second, archived: true }], completions: [] }); });
  equal(selectedHabit(), first.name);
  await act(async () => { emitHabits({ habits: [first, second], completions: [] }); });
  equal(selectedHabit(), first.name);
  await act(async () => { emitHabits({ habits: [], completions: [] }); });
  equal(document.querySelector('button.bg-cyan-400\\/10'), null);
  await act(async () => { emitHabits({ habits: [second], completions: [] }); });
  equal(selectedHabit(), second.name);
}

run().then(() => {
  required("#result").textContent = "PASS 3 mounted regressions";
}, (error: unknown) => {
  required("#result").textContent = error instanceof Error ? error.message : String(error);
});
