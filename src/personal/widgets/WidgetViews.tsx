import { useEffect, useRef, useState, type ReactNode } from "react";
import Button from "../../components/ui/Button";
import { usePlanningExecution } from "../../context/PlanningExecutionContext";
import { usePlanningState } from "../../context/PlanningStateContext";
import { useTasks } from "../../context/TaskContext";
import { useHabitExecution } from "../../context/habitExecutionContextValue";
import { useDataServices } from "../../data/DataServicesContext";
import { useWorkspace } from "../../workspace/workspaceContext";
import type { LocalFocusSnapshot } from "../../data/local/localFocusSession";
import type { PersonalWorkspace } from "../personalRegistry";
import type { AtlasCanonicalState } from "../../atlas/state/types";
import type { DailyCommandCenterModel } from "../../dashboard/dailyCommandCenterModel";
import { HabitEngine } from "../../engines/HabitEngine";
import { countdownState, localWidgetDay, safeWidgetUrl, type WidgetInstance } from "./widgetLayout";

export interface WidgetNavigation {
  navigate(page: string): void;
  openCapture(): void;
  openInbox(): void;
  openFocus(): void;
  setConnection(id: string, enabled: boolean): Promise<void>;
}

export interface WidgetViewProps {
  widget: WidgetInstance;
  state: AtlasCanonicalState;
  daily: DailyCommandCenterModel;
  recommendation: string | undefined;
  workspace: PersonalWorkspace;
  now: Date;
  navigation: WidgetNavigation;
}

function Status({ children, failure }: { children: ReactNode; failure: boolean }) {
  return children ? <p className={failure ? "mt-2 text-sm text-lifeos-danger" : "mt-2 text-sm text-lifeos-text-secondary"}
    role={failure ? "alert" : "status"}>{children}</p> : null;
}

function useWidgetAction() {
  const active = useRef(false);
  const scope = useWorkspace();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [failure, setFailure] = useState(false);
  async function run(operation: () => Promise<boolean>) {
    if (active.current || !scope.isCurrent()) return;
    active.current = true;
    setPending(true); setMessage("");
    try {
      const confirmed = await operation();
      if (!scope.isCurrent()) return;
      setFailure(!confirmed);
      setMessage(confirmed ? "Saved in this workspace." : "Save could not be confirmed. Review the full page before trying again.");
    } catch {
      if (!scope.isCurrent()) return;
      setFailure(true); setMessage("Save could not be confirmed. Review the full page before trying again.");
    } finally {
      active.current = false;
      if (scope.isCurrent()) setPending(false);
    }
  }
  return { pending, run, status: <Status failure={failure}>{pending ? "Saving…" : message}</Status> };
}

export function HabitsView({ state, now }: WidgetViewProps) {
  const execution = useHabitExecution();
  const action = useWidgetAction();
  const day = localWidgetDay(now, Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
  const habitState = { habits: [...state.habitDefinitions], completions: [...state.habitCompletions] };
  const scheduled = habitState.habits.filter(habit => HabitEngine.isScheduledForDate(habit, day))
    .map(habit => ({ ...habit, done: HabitEngine.isCompletedOnDate(habitState, habit.id, day) }));
  return <>
    <p className="text-sm text-lifeos-text-secondary">{scheduled.length
      ? `${scheduled.filter(habit => habit.done).length} of ${scheduled.length} complete today`
      : "No habits scheduled today."}</p>
    <ul className="mt-2 space-y-1">{scheduled.map(habit => <li key={habit.id}>
      <Button className="w-full justify-start break-words text-left" variant="secondary" disabled={action.pending}
        aria-pressed={habit.done} aria-label={habit.name}
        onClick={() => void action.run(async () => (await (habit.done
          ? execution.uncompleteHabit(habit.id, day) : execution.completeHabit(habit.id, day))) === true)}>
        <span aria-hidden="true">{habit.done ? "✓" : "○"}</span>{habit.name}
      </Button>
    </li>)}</ul>
    {action.status}
  </>;
}

export function TasksView({ state }: WidgetViewProps) {
  const execution = usePlanningExecution();
  const { taskRepository, planningRepository } = useDataServices();
  const { tasks: taskSnapshot } = useTasks();
  const { planningState } = usePlanningState();
  const scope = useWorkspace();
  const action = useWidgetAction();
  const [title, setTitle] = useState("");
  const hasTitle = !!title.trim();
  const taskRevision = taskRepository.revision?.authorityOf(taskSnapshot)?.revision;
  const planningRevision = planningRepository.revision?.authorityOf(planningState)?.revision;
  const savingTask = execution.taskExecutionStatus?.phase === "saving";
  const [verified, setVerified] = useState<{
    tasks: typeof taskSnapshot; planning: typeof planningState; taskRevision: number; planningRevision: number;
  }>();
  useEffect(() => {
    if (!hasTitle || savingTask || taskRevision === undefined || planningRevision === undefined) return;
    let live = true;
    // An execution receipt can commit before both providers publish their
    // fresh snapshots. Wait for that publication before quick creation.
    void Promise.all([taskRepository.initialize(), planningRepository.initialize()]).then(([currentTasks, currentPlan]) => {
      if (!live || !scope.isCurrent()) return;
      const taskMatches = taskRepository.revision?.authorityOf(currentTasks)?.revision === taskRevision;
      const planMatches = planningRepository.revision?.authorityOf(currentPlan)?.revision === planningRevision;
      setVerified(taskMatches && planMatches ? { tasks: taskSnapshot, planning: planningState, taskRevision, planningRevision } : undefined);
    }, () => { if (live) setVerified(undefined); });
    return () => { live = false; };
  }, [hasTitle, savingTask, taskRevision, planningRevision, taskSnapshot, planningState, taskRepository, planningRepository, scope]);
  const ready = !savingTask && !!verified && verified.tasks === taskSnapshot && verified.planning === planningState &&
    verified.taskRevision === taskRevision && verified.planningRevision === planningRevision;
  const tasks = [...state.tasks].sort((a, b) => Number(a.completed) - Number(b.completed) ||
    (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") || b.id - a.id).slice(0, 7);
  return <>
    {tasks.length === 0 && <p className="text-sm text-lifeos-text-secondary">Add a task to get started.</p>}
    <ul className="space-y-1">{tasks.map(task => <li key={task.id}>
      <Button variant="secondary" className="w-full justify-start break-words text-left" disabled={action.pending}
        aria-pressed={task.completed} aria-label={(task.completed ? "Reopen " : "Complete ") + task.title}
        onClick={() => void action.run(async () => {
          const result = await (task.completed ? execution.uncompleteTask(task.id) : execution.completeTask(task.id));
          return (result?.status === "saved" || result?.status === "recovered") &&
            result.receipt.owner === scope.key && result.receipt.taskId === task.id && result.receipt.completed === !task.completed;
        })}>
        <span aria-hidden="true">{task.completed ? "✓" : "○"}</span>
        <span className="min-w-0"><span className="block break-words">{task.title}</span>
          <span className="block text-xs text-lifeos-text-secondary">{task.priority} priority{task.dueDate ? " · Due " + task.dueDate : ""}</span></span>
      </Button>
    </li>)}</ul>
    <form className="mt-3 flex flex-wrap gap-2" onSubmit={event => {
      event.preventDefault();
      if (!hasTitle || !ready) return;
      void action.run(async () => {
        const result = execution.createTask({ title: title.trim(), priority: "medium" });
        if (result.status !== "accepted") return false;
        const tasks = await taskRepository.initialize();
        if (!scope.isCurrent() || !tasks.some(task => task.id === result.taskId)) return false;
        setTitle(""); return true;
      });
    }}>
      <input className="lifeos-field min-w-0 flex-1" aria-label="New widget task" placeholder="Add a task" value={title}
        maxLength={160} disabled={action.pending} onChange={event => setTitle(event.target.value)} />
      <Button type="submit" disabled={!hasTitle || !ready || action.pending}>Add task</Button>
    </form>
    {hasTitle && !ready && !action.pending && <p role="status" className="mt-2 text-sm text-lifeos-text-secondary">
      Checking saved Tasks and Planning…
    </p>}
    {action.status}
  </>;
}

export function GoalsView({ state }: WidgetViewProps) {
  return state.lifeGoals.length ? <ul className="space-y-3">{state.lifeGoals.slice(0, 5).map(goal => {
    const milestones = state.monthlyTargets.filter(month => month.goalId === goal.id);
    return <li key={goal.id} className="min-w-0 break-words">
      <p className="font-semibold">{goal.title}</p>
      <p className="text-xs text-lifeos-text-secondary">{goal.completed ? "Completed" : `${goal.progress}% progress`}
        {goal.targetDate ? " · Target " + goal.targetDate.slice(0, 10) : ""}</p>
      {milestones.length > 0 && <p className="text-xs text-lifeos-text-secondary">{milestones.filter(item => item.completed).length} of {milestones.length} monthly outcomes complete
        {milestones.find(item => !item.completed) && " · Next: " + milestones.find(item => !item.completed)?.title}</p>}
    </li>;
  })}</ul> : <p className="text-sm text-lifeos-text-secondary">Create a Life Goal in Planning.</p>;
}

export function FocusView({ workspace, state, navigation }: WidgetViewProps) {
  const scope = useWorkspace();
  const [snapshot, setSnapshot] = useState<LocalFocusSnapshot | null>();
  const [failure, setFailure] = useState(false);
  useEffect(() => {
    let live = true;
    let generation = 0;
    const refresh = () => {
      const request = ++generation;
      void workspace.focus.read(scope).then(value => {
        if (live && request === generation) { setSnapshot(value); setFailure(false); }
      }, () => { if (live && request === generation) setFailure(true); });
    };
    const cancel = workspace.database.subscribe("focus-active-sessions", refresh);
    refresh();
    return () => { live = false; cancel(); };
  }, [scope, workspace]);
  const title = state.tasks.find(task => task.id === snapshot?.session.taskId)?.title;
  return <>
    <p className="break-words text-sm text-lifeos-text-secondary">{failure ? "Focus status is unavailable." : snapshot
      ? `${snapshot.session.status === "paused" ? "Paused" : "In progress"} · ${title ?? "Open Focus to review this session"}`
      : snapshot === null ? "No active session." : "Checking Focus…"}</p>
    <Button className="mt-3" variant="secondary" onClick={navigation.openFocus}>{snapshot ? "Open active Focus" : "Open Focus"}</Button>
  </>;
}

export function AtlasView({ recommendation }: WidgetViewProps) {
  return <div className="space-y-2">
    <p className="break-words font-semibold">{recommendation ?? "Add a task or goal for a more useful ATLAS brief."}</p>
    <p className="text-sm text-lifeos-text-secondary">Open ATLAS to review available time, upcoming days, and task adjustments.</p>
  </div>;
}

export function ProgressView({ daily }: WidgetViewProps) {
  return <dl className="grid grid-cols-3 gap-2 text-sm">
    <div><dt className="text-lifeos-text-secondary">Tasks</dt><dd className="font-semibold">{daily.progress.tasksCompleted}</dd></div>
    <div><dt className="text-lifeos-text-secondary">Habits</dt><dd className="font-semibold">{daily.progress.habitsCompleted}</dd></div>
    <div><dt className="text-lifeos-text-secondary">XP today</dt><dd className="font-semibold">{daily.progress.xpEarned}</dd></div>
  </dl>;
}

export function CaptureView({ navigation }: WidgetViewProps) {
  return <div className="flex flex-wrap gap-2">
    <Button onClick={navigation.openCapture}>Quick Capture</Button>
    <Button variant="secondary" onClick={navigation.openInbox}>Open Capture inbox</Button>
  </div>;
}

function SourceLink({ url, label }: { url: string; label: string }) {
  const href = safeWidgetUrl(url);
  return href ? <a className="mt-2 inline-flex min-h-11 items-center break-all text-sm font-semibold text-lifeos-accent underline"
    href={href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">{label}</a> : null;
}

export function PersonalView({ widget, now }: WidgetViewProps) {
  if (widget.type === "note") return <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{widget.config.text}</p>;
  if (widget.type === "bookmark") return <>
    <p className="break-words font-semibold">{widget.config.title}</p>
    {widget.config.description && <p className="break-words text-sm text-lifeos-text-secondary">{widget.config.description}</p>}
    <SourceLink url={widget.config.url} label="Open bookmark" />
    {widget.config.reviewedAt && <p className="text-xs text-lifeos-text-secondary">Source reviewed by you on {widget.config.reviewedAt}</p>}
  </>;
  if (widget.type === "world-clock" || widget.type === "clock") {
    const zone = widget.type === "world-clock" ? widget.config.zone : undefined;
    return <>
      <p className="text-3xl font-semibold tabular-nums">{new Intl.DateTimeFormat(undefined, { timeStyle: "short", timeZone: zone }).format(now)}</p>
      <p className="break-words text-sm text-lifeos-text-secondary">{widget.type === "world-clock" ? widget.config.label || widget.config.zone : "Device time"}</p>
    </>;
  }
  if (widget.type !== "photo" && widget.type !== "countdown") return null;
  const photo = widget.config.image;
  const picture = photo && <img className="max-h-64 w-full rounded-lg object-cover" loading="lazy"
    src={`data:${photo.mime};base64,${photo.base64}`} alt={widget.type === "photo" ? widget.config.caption : ""} />;
  if (widget.type === "photo") return <figure>{picture}{widget.config.caption && <figcaption className="mt-2 break-words text-sm">{widget.config.caption}</figcaption>}</figure>;
  const { days, elapsed } = countdownState(widget.config, now);
  return <>
    {picture}
    <p className="mt-2 break-words font-semibold">{widget.config.title}</p>
    <p className="text-2xl font-semibold tabular-nums">{elapsed ? "Elapsed" : days === 0 ? "Today" : `${days} ${days === 1 ? "day" : "days"} left`}</p>
    <p className="break-words text-sm text-lifeos-text-secondary">{widget.config.date}{widget.config.time ? " · " + widget.config.time : ""} · {widget.config.zone}</p>
    <p className="text-xs text-lifeos-text-secondary">{widget.config.reviewedAt
      ? "Date reviewed by you on " + widget.config.reviewedAt : "Manually confirmed date"}</p>
    <SourceLink url={widget.config.url} label="Open source" />
  </>;
}
