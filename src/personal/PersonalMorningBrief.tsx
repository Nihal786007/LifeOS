import { useMemo } from "react";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import { AtlasSignal } from "../components/atlas/AtlasSignal";
import { useAtlasCanonicalState } from "../atlas/state/useAtlasCanonicalState";
import { composeDailyPlan } from "../atlas/dailyPlan/composeDailyPlan";
import type { AtlasAIOrchestrator } from "../atlas/orchestration/AtlasAIOrchestrator";
import type { PersonalWorkspace } from "./personalRegistry";
import { PrimeCenter } from "./atlas/PrimeCenter";
import { usePrimeDate } from "./atlas/usePrimeDate";

export function PersonalMorningBrief({ orchestrator, navigate, workspace }: {
  orchestrator: Pick<AtlasAIOrchestrator, "buildDeterministicPackage">;
  navigate(destination: "tasks" | "planning" | "habits"): void;
  workspace?: PersonalWorkspace;
}) {
  const { current: state, refresh } = usePrimeDate(useAtlasCanonicalState());
  const { report, plan } = useMemo(() => {
    const pack = orchestrator.buildDeterministicPackage(state);
    return { report: pack.intelligenceReport, plan: composeDailyPlan(state, pack) };
  }, [state, orchestrator]);

  return <div className="mx-auto max-w-5xl space-y-5">
    <header className="lifeos-page-header flex flex-wrap items-start justify-between gap-4">
      <div className="flex min-w-0 items-start gap-3">
        <AtlasSignal state={!plan ? "unavailable" : plan.sequence.length || plan.warnings.length ? "available" : "ready"} />
        <div className="min-w-0">
        <h1 className="lifeos-page-title">ATLAS morning brief</h1>
        <p className="lifeos-page-description">See what fits today, protect your commitments, and compare changes before making them.</p>
        </div>
      </div>
      <Button variant="secondary" onClick={refresh}>Refresh brief</Button>
    </header>
    {workspace && <PrimeCenter workspace={workspace} state={state} report={report} brief={plan} />}
    {!plan ? <p role="status">ATLAS couldn’t build your brief. Try refreshing it.</p> : <>
      <Card>
        <h2 className="text-xl font-bold">What matters today</h2>
        <p className="mt-2 text-lifeos-text-secondary">{plan.nextStep}</p>
        {plan.sequence.length ? <ol className="mt-4 list-decimal space-y-4 pl-5">
          {plan.sequence.map(task => <li key={task.id} className="break-words [overflow-wrap:anywhere]">
            <p className="font-semibold">{task.title}</p>
            <p className="text-sm text-lifeos-text-secondary">{task.due === "overdue" ? "Overdue" :
              task.due === "today" ? "Due today" : task.due === "upcoming" ? "Due " + task.dueDate :
                task.due === "unknown" ? "Deadline unknown" : "No deadline"}</p>
            {task.alignment.length > 0 && <p className="mt-1 text-sm text-lifeos-text-secondary">
              {task.alignment.map(link => link.kind + ": " + link.title).join(" → ")}
            </p>}
            <details className="mt-2 rounded-xl bg-lifeos-surface-secondary p-3 text-sm">
              <summary className="cursor-pointer font-semibold">Why this task</summary>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                {[...task.reasons, ...task.evidence.map(item => item.explanation)].map((text, i) => <li key={i}>{text}</li>)}
              </ul>
            </details>
          </li>)}
        </ol> : <p className="mt-3 text-lifeos-muted">Add a goal or an open task so ATLAS can help you decide what to work on.</p>}
        <div className="mt-4 flex flex-wrap gap-2">
          <Button onClick={() => navigate("tasks")}>Open Tasks</Button>
          <Button variant="secondary" onClick={() => navigate("planning")}>Open Planning</Button>
        </div>
      </Card>
      <Card>
        <h2 className="text-xl font-bold">Scheduled habits</h2>
        {plan.habits.length ? <ul className="mt-3 space-y-2">{plan.habits.map(habit =>
          <li key={habit.id} className="break-words">{habit.name} · {habit.completed ? "Done" : "Still open"}</li>)}</ul>
          : <p className="mt-3 text-lifeos-muted">No habits are scheduled today.</p>}
        <Button className="mt-4" variant="secondary" onClick={() => navigate("habits")}>Open Habits</Button>
      </Card>
      {plan.warnings.length > 0 && <Card>
        <h2 className="text-xl font-bold">Needs attention</h2>
        <ul className="mt-3 space-y-3">{plan.warnings.map(warning => <li key={warning.id} className="break-words">
          <p className="font-semibold">{warning.title}</p>
          {warning.reasons.map(reason => <p className="text-sm text-lifeos-text-secondary" key={reason}>{reason}</p>)}
        </li>)}</ul>
      </Card>}
      <p className="text-sm text-lifeos-muted">Brief for {plan.date}. The order uses your saved priorities and relationships.</p>
      <details className="lifeos-surface-panel p-4">
        <summary className="cursor-pointer font-semibold">What this brief can tell you</summary>
        <ul className="mt-3 list-disc space-y-2 pl-5 text-sm">{plan.limitations.map(text => <li key={text}>{text}</li>)}</ul>
      </details>
    </>}
  </div>;
}
