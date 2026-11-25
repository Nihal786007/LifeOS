import { lazy, type ComponentType } from "react";
import { AtlasView, CaptureView, FocusView, GoalsView, HabitsView, PersonalView, ProgressView, TasksView, type WidgetViewProps } from "./WidgetViews";
import type { WidgetSize, WidgetType } from "./widgetLayout";

export type { WidgetNavigation } from "./WidgetViews";

interface Definition {
  name: string;
  description: string;
  category: "Productivity" | "Personal" | "Connected";
  sizes: readonly WidgetSize[];
  configVersion: 1;
  fields: readonly string[];
  render: ComponentType<WidgetViewProps>;
  destination?: string;
  dependencies: readonly string[];
  actions: readonly string[];
}

const sizes = ["compact", "wide"] as const;
const native = { category: "Productivity", sizes, configVersion: 1, fields: [] } as const;
const personal = { category: "Personal", sizes, configVersion: 1, render: PersonalView, dependencies: [] } as const;
const connected = { category: "Connected", sizes, configVersion: 1,
  render: lazy(() => import("../connectors/ConnectedWidgetView")), dependencies: ["public-information"],
  actions: ["enable", "disconnect", "refresh", "clear-cache"] } as const;

export const widgetRegistry: Record<WidgetType, Definition> = {
  habits: { ...native, name: "Habits", description: "Check today’s scheduled habits.", render: HabitsView, destination: "habits", dependencies: ["habits"], actions: ["complete", "reopen"] },
  tasks: { ...native, name: "Tasks", description: "See deadlines and check off tasks.", render: TasksView, destination: "tasks", dependencies: ["tasks"], actions: ["complete", "reopen", "create"] },
  goals: { ...native, name: "Goals", description: "Track Life Goals and upcoming milestones.", render: GoalsView, destination: "planning", dependencies: ["goals", "monthly-outcomes"], actions: [] },
  focus: { ...native, name: "Focus", description: "Return to your current Focus session.", render: FocusView, dependencies: ["focus", "tasks"], actions: ["open-focus"] },
  atlas: { ...native, name: "ATLAS", description: "See a suggestion based on your saved workspace.", render: AtlasView, destination: "atlas", dependencies: ["atlas-brief"], actions: [] },
  progress: { ...native, name: "Progress", description: "See today’s completed work and earned XP.", render: ProgressView, destination: "statistics", dependencies: ["history", "tasks", "habits"], actions: [] },
  capture: { ...native, name: "Quick Capture", description: "Save an idea to your existing inbox.", render: CaptureView, dependencies: ["captures"], actions: ["open-capture", "open-inbox"] },
  countdown: { ...personal, name: "Countdown", description: "Count the days to a date you confirm.", fields: ["Event", "Date", "Time zone", "Source", "Image"], actions: ["open-source"] },
  note: { ...personal, name: "Sticky Note", description: "Keep a short personal note in view.", fields: ["Note"], actions: [] },
  bookmark: { ...personal, name: "Bookmark", description: "Keep a link to a site you choose.", fields: ["Title", "Website", "Description"], actions: ["open-source"] },
  photo: { ...personal, name: "Photo", description: "Display a photo stored in this workspace.", fields: ["Image", "Caption"], actions: [] },
  clock: { ...personal, name: "Clock", description: "Show the time on this device.", fields: [], actions: [] },
  "world-clock": { ...personal, name: "World Clock", description: "See the local time in another time zone.", fields: ["Label", "Time zone"], actions: [] },
  weather: { ...connected, name: "Weather", description: "Current conditions and a three-day forecast for a city you choose.", fields: ["Location", "Refresh"] },
  news: { ...connected, name: "RSS News", description: "Read headlines from one reviewed public NASA feed.", fields: ["Feed", "Category", "Refresh"] },
};
