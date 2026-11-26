import { useEffect, useRef, useState } from "react";
import type { LocalFocusSession, LocalFocusSnapshot } from "../data/local/localFocusSession";
import { useTasks } from "../context/TaskContext";
import { useWorkspace } from "../workspace/workspaceContext";
import FocusMode from "./FocusMode";
import FocusHistoryView from "./FocusHistoryView";
import type { FocusCompletionSummary } from "./focusAudit";
import type { AtlasAIOrchestrator } from "../atlas/orchestration/AtlasAIOrchestrator";

interface Props {
  focus: LocalFocusSession;
  orchestrator: Pick<AtlasAIOrchestrator, "buildDeterministicPackage">;
  initialTaskId?: number;
  onContinue(): void;
  onExit(): void;
  onOpenTasks?(): void;
  onSavedSession?(kind: "started" | "completed"): void;
}

function LocalFocusScreen({ focus, orchestrator, initialTaskId, onContinue, onExit, onOpenTasks, onSavedSession }: Props) {
  const workspace = useWorkspace();
  const { tasks } = useTasks();
  const [snapshot, setSnapshot] = useState<LocalFocusSnapshot | null>(null);
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  const [elapsedMs, setElapsedMs] = useState(0);
  const [uncertain, setUncertain] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<FocusCompletionSummary | null>(null);
  const [latest, setLatest] = useState<FocusCompletionSummary | null>(null);
  const busy = useRef(false);
  const alive = useRef(false);
  const running = snapshot?.session.status === "running";

  useEffect(() => {
    let active = true;
    alive.current = true;
    void Promise.all([focus.read(workspace), focus.readFinalizations(workspace)]).then(([session, receipts]) => {
      if (!active || !workspace.isCurrent()) return;
      setSnapshot(session);
      setUncertain(!!session);
      const event = receipts.flatMap(row => row.event ? [row.event] : [])
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
      if (event) setLatest({ executionRecord: event, durationMs: Number(event.metadata?.durationMs), alreadyRecorded: true });
      setPhase("ready");
    }).catch(() => {
      if (!active || !workspace.isCurrent()) return;
      setError("Focus could not read the saved session.");
      setPhase("error");
    });
    return () => { active = false; alive.current = false; };
  }, [focus, workspace]);

  useEffect(() => {
    if (!running) return;
    let last = window.performance.now();
    let wall = Date.now();
    const hidden = () => {
      setUncertain(true);
      last = window.performance.now();
      wall = Date.now();
    };
    const interval = window.setInterval(() => {
      const next = window.performance.now();
      const nextWall = Date.now();
      const gap = next - last;
      const wallGap = nextWall - wall;
      last = next;
      wall = nextWall;
      if (document.hidden || gap > 1_500 || Math.abs(gap - wallGap) > 500 || gap < 0) {
        setUncertain(true);
        return;
      }
      setElapsedMs(value => value + Math.floor(gap));
    }, 1_000);
    document.addEventListener("visibilitychange", hidden);
    return () => { window.clearInterval(interval); document.removeEventListener("visibilitychange", hidden); };
  }, [running]);

  const current = () => alive.current && workspace.isCurrent();
  async function run(work: () => Promise<void>) {
    if (busy.current || phase !== "ready" || !current()) return;
    busy.current = true;
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      await work();
    } catch {
      if (!current()) return;
      setError("The Focus change could not be confirmed. Review the saved session before trying again.");
      try {
        const saved = await focus.read(workspace);
        if (current()) { setSnapshot(saved); setUncertain(true); }
      } catch {
        if (current()) setPhase("error");
      }
    } finally {
      busy.current = false;
      if (current()) setSaving(false);
    }
  }

  function start(taskId: number) {
    void run(async () => {
      const saved = await focus.start(taskId, crypto.randomUUID(), new Date().toISOString(), workspace);
      if (!current()) return;
      setSnapshot(saved);
      setElapsedMs(0);
      setUncertain(false);
      setOutcome(null);
      onSavedSession?.("started");
    });
  }

  function change(kind: "pause" | "resume" | "cancel" | "complete", confirmedMs?: number) {
    if (!snapshot) return Promise.resolve();
    return run(async () => {
      if (kind === "complete" && (!Number.isSafeInteger(confirmedMs) || (confirmedMs ?? 0) <= 0)) {
        setError("Enter a positive duration before saving.");
        return;
      }
      const result = await focus.transition(snapshot, kind === "complete" ? { kind, confirmedMs: confirmedMs! } : { kind },
        new Date().toISOString(), workspace);
      if (!current()) return;
      if ("session" in result) {
        setSnapshot(result);
        return;
      }
      const receipt = "receipt" in result ? result.receipt : await focus.reconcile(result.sessionId, workspace).catch(() => null);
      if (!current()) return;
      if (!receipt) {
        setPhase("error");
        setError("The result is unknown. Reopen Focus to check saved sessions before trying again.");
        return;
      }
      setSnapshot(null);
      if (!receipt.event) {
        setMessage("Session cancelled.");
        return;
      }
      const summary = { executionRecord: receipt.event, durationMs: Number(receipt.event.metadata?.durationMs),
        alreadyRecorded: result.status !== "saved" };
      setOutcome(summary);
      setLatest(summary);
      setMessage(result.status === "saved" ? "Focus session saved." : "Saved Focus session recovered.");
      if (result.status === "saved") onSavedSession?.("completed");
    });
  }

  return <FocusMode orchestrator={orchestrator} initialTaskId={initialTaskId} onContinue={onContinue} onExit={onExit} onOpenTasks={onOpenTasks} historyView={FocusHistoryView}
    controller={{
      phase, session: snapshot?.session ?? null, task: tasks.find(task => task.id === snapshot?.session.taskId) ?? null,
      elapsedMs, error, outcome, start, pause: () => void change("pause"), resume: () => void change("resume"),
      end: async () => undefined, clearOutcome: () => setOutcome(null),
    }}
    localReview={{ saving, message, uncertain, canRecover: !!latest && !outcome && !snapshot,
      recover: () => setOutcome(latest), cancel: () => void change("cancel"),
      save: durationMs => change("complete", durationMs) }}
  />;
}

/** Explicit internal composition. No public route or authenticated storage access. */
export function LocalFocusApplication(props: Props) {
  const workspace = useWorkspace();
  if (workspace.identity.kind !== "local" || props.focus.owner !== workspace.key) {
    throw new Error("Focus requires the matching local workspace");
  }
  return <LocalFocusScreen key={workspace.key} {...props} />;
}
