import { useMemo, useRef, useState, type ComponentType } from "react";
import {
  FaArrowLeft,
  FaBolt,
  FaCheck,
  FaCirclePause,
  FaCirclePlay,
  FaFlagCheckered,
  FaStop,
} from "react-icons/fa6";

import type { AtlasAIOrchestrator } from "../atlas/orchestration/AtlasAIOrchestrator";
import { useAtlasCanonicalState } from "../atlas/state/useAtlasCanonicalState";
import Button from "../components/ui/Button";
import Modal from "../components/ui/Modal";
import { useApp } from "../context/AppContext";
import { usePlanningExecution } from "../context/PlanningExecutionContext";
import { TaskRelationshipEngine } from "../engines/TaskRelationshipEngine";
import { captureFocusThought, completeFocusedTask } from "./focusAudit";
import type { FocusEvidenceSource } from "./focusEvidence";
import { buildFocusInsights } from "./focusInsights";
import type { FocusSessionController } from "./useFocusSession";
import { useOptionalWorkspace } from "../workspace/workspaceContext";

interface FocusModeProps {
  orchestrator: Pick<AtlasAIOrchestrator, "buildDeterministicPackage">;
  controller: FocusSessionController;
  initialTaskId?: number;
  onContinue(): void;
  onExit(): void;
  onOpenTasks?(): void;
  historyView?: ComponentType<{ state: FocusEvidenceSource }>;
  localReview?: {
    saving: boolean;
    message: string | null;
    uncertain: boolean;
    canRecover: boolean;
    recover(): void;
    cancel(): void;
    save(durationMs: number): Promise<void>;
  };
}

function formatDuration(value: number): string {
  const totalSeconds = Math.floor(value / 1_000);
  const hours = Math.floor(totalSeconds / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;
  return [hours, minutes, seconds].map((part) => String(part).padStart(2, "0")).join(":");
}

export default function FocusMode({ orchestrator, controller, initialTaskId, onContinue, onExit, onOpenTasks, localReview, historyView: HistoryView }: FocusModeProps) {
  const state = useAtlasCanonicalState();
  const planning = usePlanningExecution();
  const { addCapture } = useApp();
  const workspace = useOptionalWorkspace();
  const [selectedTaskId, setSelectedTaskId] = useState<number | "">(() => initialTaskId ?? "");
  const [captureText, setCaptureText] = useState("");
  const [captureStatus, setCaptureStatus] = useState<string | null>(null);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [reviewSeconds, setReviewSeconds] = useState("");
  const [taskCompletion, setTaskCompletion] = useState<"idle" | "saving" | "unconfirmed">("idle");
  const completing = useRef(false);
  const validReview = /^\d+$/.test(reviewSeconds) && Number(reviewSeconds) > 0 &&
    Number.isSafeInteger(Number(reviewSeconds) * 1_000);
  const localDisabled = !!localReview && (localReview.saving || controller.phase !== "ready");

  const availableTasks = useMemo(() => state.tasks.filter((task) => !task.completed), [state.tasks]);
  const activeSelection = availableTasks.some((task) => task.id === selectedTaskId) ? selectedTaskId : "";
  const selected = controller.task?.id ?? activeSelection;
  const relationship = useMemo(() => selected !== "" ? TaskRelationshipEngine.resolve({
    tasks: [...state.tasks],
    lifeGoals: [...state.lifeGoals],
    monthlyTargets: [...state.monthlyTargets],
    weeklyTargets: [...state.weeklyTargets],
  }, selected) : null, [selected, state.lifeGoals, state.monthlyTargets, state.tasks, state.weeklyTargets]);
  const priorities = useMemo(
    () => orchestrator.buildDeterministicPackage(state).intelligenceReport.priorities.rankedTasks,
    [orchestrator, state]
  );
  const nextTask = useMemo(() => priorities
    .map((priority) => state.tasks.find((task) => task.id === priority.taskId))
    .find((task) => task && !task.completed && task.id !== (controller.task?.id ?? controller.outcome?.executionRecord.entityId)),
  [controller.outcome?.executionRecord.entityId, controller.task?.id, priorities, state.tasks]);
  const focusMinutesToday = useMemo(() => {
    return Math.floor(buildFocusInsights({tasks:[...state.tasks],lifeGoals:[...state.lifeGoals],monthlyTargets:[...state.monthlyTargets],weeklyTargets:[...state.weeklyTargets],executionRecords:state.executionHistory},"today",new Date(),Intl.DateTimeFormat().resolvedOptions().timeZone).totalMs/60_000);
  }, [state]);
  const tasksCompletedToday = useMemo(() => {
    const today = new Date().toLocaleDateString("en-CA");
    return state.tasks.filter((task) => task.completedAt && new Date(task.completedAt).toLocaleDateString("en-CA") === today).length;
  }, [state.tasks]);

  async function submitCapture() {
    setCaptureStatus(null);
    try {
      if (await captureFocusThought(captureText, addCapture)) {
        setCaptureText("");
        setCaptureStatus("Captured without interrupting the timer.");
      }
    } catch {
      setCaptureStatus("Capture could not be saved.");
    }
  }

  async function finishFocusedTask(id: number) {
    if (!localReview) {
      completeFocusedTask(id, planning.completeTask);
      controller.clearOutcome();
      onExit();
      return;
    }
    if (completing.current || taskCompletion !== "idle" || !workspace?.isCurrent()) return;
    completing.current = true;
    setTaskCompletion("saving");
    try {
      const result = await planning.completeTask(id);
      if (!workspace.isCurrent()) return;
      if ((result?.status === "saved" || result?.status === "recovered") &&
          result.receipt.owner === workspace.key && result.receipt.taskId === id && result.receipt.completed) {
        controller.clearOutcome();
        onExit();
        return;
      }
      setTaskCompletion("unconfirmed");
    } catch {
      if (workspace.isCurrent()) setTaskCompletion("unconfirmed");
    } finally { completing.current = false; }
  }

  if (controller.phase === "loading") {
    return <div className="flex min-h-dvh items-center justify-center bg-lifeos-app text-lifeos-muted">Restoring Focus Mode…</div>;
  }

  return (
    <main className="min-h-dvh bg-lifeos-app px-4 py-6 text-lifeos-text sm:px-6 lg:px-10">
      <div className="mx-auto max-w-5xl">
        <header className="flex items-center justify-between gap-4">
          {controller.session
            ? <div className="h-10 w-10" aria-hidden="true" />
            : <button type="button" onClick={onExit} className="lifeos-icon-button" aria-label="Leave Focus Mode"><FaArrowLeft /></button>}
          <div className="text-center">
            <p className="lifeos-page-eyebrow">LifeOS</p>
            <h1 className="text-xl font-bold tracking-tight">Focus Mode</h1>
          </div>
          <div className="min-w-24 text-right text-xs leading-5 text-lifeos-muted"><span className="block">{tasksCompletedToday} tasks done</span><span>{focusMinutesToday}m focused</span></div>
        </header>

        {controller.error && <p role="alert" className="mt-5 rounded-xl border border-lifeos-danger/40 bg-lifeos-danger/10 p-3 text-sm text-lifeos-danger">{controller.error}</p>}
        {localReview?.saving && <p role="status">Saving Focus…</p>}
        {localReview?.message && <p role="status">{localReview.message}</p>}
        {localReview?.canRecover && <Button variant="secondary" onClick={localReview.recover}>View last saved session</Button>}
        {localReview && controller.session && (!controller.task || controller.task.completed) &&
          <p>The original task is unavailable. <Button disabled={localDisabled} onClick={localReview.cancel}>Cancel session</Button></p>}

        {!controller.session && !controller.outcome && (
          <section className="mx-auto mt-12 max-w-2xl lifeos-surface-panel p-6 sm:p-8">
            <p className="lifeos-page-eyebrow">Choose one thing</p>
            <h2 className="mt-2 text-2xl font-bold">What deserves your full attention?</h2>
            {availableTasks.length === 0 ? (
              <div className="lifeos-empty-state mt-6">No active tasks are available. Create one in Tasks, then return to Focus Mode.
                {onOpenTasks && <div className="mt-3"><Button onClick={onOpenTasks}>Open Tasks</Button></div>}
              </div>
            ) : (
              <>
                <label htmlFor="focus-task" className="mt-7 block text-sm font-semibold text-lifeos-text-secondary">Task</label>
                <select id="focus-task" value={activeSelection} onChange={(event) => setSelectedTaskId(event.target.value ? Number(event.target.value) : "")} className="mt-2 min-h-12 w-full rounded-xl border border-lifeos-border bg-lifeos-surface-secondary px-4 text-lifeos-text focus:border-lifeos-accent focus:outline-none">
                  <option value="">Select an active task</option>
                  {availableTasks.map((task) => <option key={task.id} value={task.id}>{task.title}</option>)}
                </select>
                {onOpenTasks && relationship?.lifeGoal && <p className="mt-2 text-sm text-lifeos-muted">Supports {relationship.lifeGoal.title}</p>}
                <Button className="mt-5 w-full" disabled={activeSelection === "" || localDisabled} onClick={() => activeSelection !== "" && controller.start(activeSelection)}><FaCirclePlay /> Start Focus</Button>
              </>
            )}
          </section>
        )}

        {controller.session && controller.task && (
          <section data-focus-timer="" className="mx-auto mt-10 max-w-3xl text-center">
            <p className="lifeos-page-eyebrow">{controller.session.status === "running" ? "Focused now" : "Session paused"}</p>
            <h2 className="mt-4 text-3xl font-bold sm:text-5xl">{controller.task.title}</h2>
            {relationship && (relationship.weeklyTarget || relationship.monthlyTarget || relationship.lifeGoal) && (
              <p className="mt-3 text-sm text-lifeos-text-secondary">
                {[relationship.lifeGoal?.title, relationship.monthlyTarget?.title, relationship.weeklyTarget?.title].filter(Boolean).join(" → ")}
              </p>
            )}
            <p className="mt-10 font-mono text-6xl font-bold tabular-nums text-lifeos-accent sm:text-8xl" aria-label={`Elapsed focus time ${formatDuration(controller.elapsedMs)}`}>{formatDuration(controller.elapsedMs)}</p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              {controller.session.status === "running"
                ? <Button variant="secondary" disabled={localDisabled} onClick={controller.pause}><FaCirclePause /> Pause</Button>
                : <Button disabled={localDisabled} onClick={controller.resume}><FaCirclePlay /> Resume</Button>}
              <Button variant="danger" disabled={localDisabled || (!!localReview && controller.task.completed)} onClick={() => {
                if (localReview) setReviewSeconds(String(Math.floor(controller.elapsedMs / 1_000)));
                setConfirmEnd(true);
              }}><FaStop /> End Session</Button>
              {localReview && !controller.task.completed && <Button variant="secondary" disabled={localDisabled} onClick={localReview.cancel}>Cancel session</Button>}
            </div>

            <div className="mx-auto mt-12 max-w-xl rounded-2xl border border-lifeos-border bg-lifeos-surface p-5 text-left">
              <div className="flex items-center gap-2"><FaBolt className="text-lifeos-accent" /><h3 className="font-bold">Quick Capture</h3></div>
              <p className="mt-1 text-xs text-lifeos-muted">Save a thought without changing this session.</p>
              <textarea value={captureText} onChange={(event) => setCaptureText(event.target.value)} rows={2} placeholder="What should you remember later?" className="mt-4 w-full resize-none rounded-xl border border-lifeos-border bg-lifeos-surface-secondary p-3 text-sm text-lifeos-text focus:border-lifeos-accent focus:outline-none" />
              <div className="mt-3 flex items-center justify-between gap-3"><span className="text-xs text-lifeos-muted" role="status">{captureStatus}</span><Button variant="secondary" disabled={!captureText.trim()} onClick={() => void submitCapture()}>Capture</Button></div>
            </div>
          </section>
        )}

        {controller.outcome && (
          <section className="mx-auto mt-12 max-w-2xl lifeos-surface-panel p-6 text-center sm:p-8">
            <FaFlagCheckered className="mx-auto text-3xl text-lifeos-accent" />
            <p className="lifeos-page-eyebrow mt-4">Session recorded</p>
            <h2 className="mt-2 text-3xl font-bold">{formatDuration(controller.outcome.durationMs)} focused</h2>
            <p className="mt-3 text-sm text-lifeos-text-secondary">Ending Focus Mode kept the task open and recorded one zero-XP audit event.</p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              {taskCompletion === "unconfirmed" ? <>
                <p role="alert" className="w-full text-sm text-lifeos-danger">Task completion could not be confirmed. Check Tasks before trying again.</p>
                <Button variant="secondary" onClick={() => { controller.clearOutcome(); (onOpenTasks ?? onExit)(); }}>Check Tasks</Button>
              </> : <>
                <Button disabled={taskCompletion === "saving"} onClick={() => void finishFocusedTask(controller.outcome!.executionRecord.entityId)}>
                  <FaCheck /> {taskCompletion === "saving" ? "Saving task…" : "Complete Task"}
                </Button>
                <Button disabled={taskCompletion === "saving"} variant="secondary" onClick={() => { controller.clearOutcome(); onExit(); }}>Keep Task Open</Button>
              </>}
            </div>
            {nextTask && taskCompletion === "idle" && <button type="button" onClick={() => { onContinue(); setSelectedTaskId(nextTask.id); controller.clearOutcome(); }} className="mt-6 text-sm font-semibold text-lifeos-accent hover:underline">Next suggested task: {nextTask.title}</button>}
          </section>
        )}
        {!controller.session && HistoryView && <HistoryView state={{tasks:[...state.tasks],lifeGoals:[...state.lifeGoals],monthlyTargets:[...state.monthlyTargets],weeklyTargets:[...state.weeklyTargets],executionRecords:state.executionHistory}}/>}
      </div>

      <Modal dismissOnBackdrop open={confirmEnd} title={localReview ? "Review focus duration" : "End this focus session?"}
        description={localReview ? "Only the duration you confirm will be recorded. Your task stays open and the session awards 0 XP."
          : "The elapsed time will be recorded with 0 XP. Your task will stay open unless you explicitly complete it afterward."} onClose={() => setConfirmEnd(false)}>
        {localReview && <>
          <label htmlFor="local-focus-duration">Focused time in seconds</label>
          <input id="local-focus-duration" inputMode="numeric" className="lifeos-input mb-3 block w-full"
            value={reviewSeconds} onChange={event => setReviewSeconds(event.target.value)} />
          <p className="mb-3 text-sm text-lifeos-muted">{localReview.uncertain
            ? "Some elapsed time could not be measured. Enter only the time you know you spent focusing."
            : "The starting estimate uses observed time in this open tab. Adjust it as needed."}</p>
        </>}
        <div className="flex justify-end gap-3"><Button variant="ghost" onClick={() => setConfirmEnd(false)}>Continue focusing</Button><Button variant="danger"
          disabled={!!localReview && (!validReview || localDisabled)} onClick={() => {
            setConfirmEnd(false);
            if (localReview) void localReview.save(Number(reviewSeconds) * 1_000);
            else void controller.end();
          }}>{localReview ? "Save confirmed duration" : "End Session"}</Button></div>
      </Modal>
    </main>
  );
}
