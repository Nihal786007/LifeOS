import { lazy, Suspense, useMemo, useState } from "react";
import Card from "../../components/ui/Card";
import type { AtlasDailyPlan } from "../../atlas/dailyPlan/composeDailyPlan";
import { assessGoals } from "../../atlas/prime/decisionSupport";
import { buildLifeSnapshot, primeClock } from "../../atlas/prime/lifeSnapshot";
import { scheduleDay } from "../../atlas/prime/scheduler";
import type { AtlasIntelligenceReport } from "../../atlas/coordinator/types";
import type { AtlasCanonicalState } from "../../atlas/state/types";
import type { PersonalWorkspace } from "../personalRegistry";
import { PrimeInputForms } from "./PrimeInputForms";
import { GoalResults, ScenarioComparison, ScheduleResults } from "./PrimeResults";
import { usePrimePlanningInputs } from "./usePrimePlanningInputs";
import { PriorityReview } from "./PriorityReview";

const RollingPlanning = lazy(() => import("./RollingPlanning"));

export function PrimeCenter({ workspace, state, report, brief }: {
  workspace: PersonalWorkspace; state: AtlasCanonicalState; report: AtlasIntelligenceReport; brief: AtlasDailyPlan | null;
}) {
  const { row, focus, save, busy, message, problem } = usePrimePlanningInputs(workspace);
  const [alternate, setAlternate] = useState(false);
  const [rollingOpen, setRollingOpen] = useState(false);
  const snapshot = useMemo(() => row && buildLifeSnapshot(state, report, brief, row.inputs,
    primeClock(new Date(state.capturedAt)), focus), [state, report, brief, row, focus]);
  const mode = row?.inputs.orderPreference?.enabled ? "shorter-first" : "recommended";
  const recommended = useMemo(() => snapshot && scheduleDay(snapshot, mode), [snapshot, mode]);
  const alternative = useMemo(() => snapshot && alternate ? scheduleDay(snapshot, mode === "recommended" ? "shorter-first" : "recommended") : undefined, [snapshot, alternate, mode]);
  const goals = useMemo(() => snapshot && recommended ? assessGoals(snapshot, recommended) : [], [snapshot, recommended]);
  if (problem || !snapshot || !row || !recommended) return <Card><p role={problem ? "alert" : "status"}>
    {problem ? "ATLAS could not read saved planning inputs." : "Opening today’s planning inputs…"}
  </p></Card>;
  const issues = [...snapshot.stale, ...snapshot.missing];
  const hasPlan = recommended.kind === "budget" || recommended.kind === "timed";
  const dayKey = snapshot.clock.date + "|" + snapshot.clock.zone;
  return <div data-atlas-prime="" className="min-w-0 space-y-5">
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <Card className="space-y-3">
        <h2 className="text-xl font-bold">Today’s situation</h2>
        <p className="text-sm text-lifeos-text-secondary">{snapshot.verified.goals.length} active goals · {
          snapshot.verified.scheduledHabits - snapshot.verified.completedScheduledHabits} scheduled habits still open</p>
        <p className="text-sm text-lifeos-text-secondary">{snapshot.verified.recordedFocusSessions} Focus sessions in your History</p>
        {issues.length > 0 && <ul className="list-disc space-y-1 pl-5 text-sm">{issues.map(issue => <li key={issue}>{issue}</li>)}</ul>}
        <p className="text-sm text-lifeos-muted">ATLAS uses your estimates and protected time. It does not move tasks or make appointments.</p>
      </Card>
      <div className="space-y-2">
        <PrimeInputForms key={dayKey} snapshot={snapshot} row={row} busy={busy} save={save} />
        {message && <p role="status" className="px-1 text-sm">{message}</p>}
      </div>
    </div>
    <section aria-label="Recommended daily plan"><Card className="space-y-3">
      <h2 className="text-xl font-bold">Recommended plan</h2>
      {mode === "shorter-first" && <p className="text-sm">Uses your confirmed preference to try shorter work first within the same urgency level.</p>}
      <ScheduleResults plan={recommended} />
      <details className="rounded-xl p-3 lifeos-surface-panel">
        <summary className="cursor-pointer font-semibold">How this plan is made</summary>
        <p className="mt-2 text-sm text-lifeos-text-secondary">ATLAS protects confirmed commitments first, gives overdue and due-today work priority, then uses the saved task ranks. It reserves the upper end of each estimate and preserves prerequisites, breaks and buffer time. Only fully assigned work appears in the plan. Split sessions use at least 15 minutes unless the entire task is shorter.</p>
        <p className="mt-2 text-sm text-lifeos-text-secondary">The planner works on today’s local date. It tests tasks in order and may miss a better arrangement. Overdue work can still be planned today, with the original deadline visible.</p>
      </details>
      {hasPlan && <details className="rounded-xl p-3 lifeos-surface-panel" onToggle={event => setAlternate(event.currentTarget.open)}>
        <summary className="cursor-pointer font-semibold">{mode === "recommended" ? "Alternative · fit shorter work first" : "Alternative · follow saved task ranks"}</summary>
        <p className="my-2 text-sm text-lifeos-text-secondary">Compare a different order within the same urgency level. Protected commitments and dependencies still apply.</p>
        {alternative && <ScheduleResults plan={alternative} />}
      </details>}
    </Card></section>
    <Card className="space-y-3">
      <h2 className="text-xl font-bold">Goal feasibility</h2>
      <p className="text-sm text-lifeos-text-secondary">Based on linked tasks, recorded deadlines, and confirmed capacity for today.</p>
      <GoalResults goals={goals} />
    </Card>
    <details className="space-y-4 rounded-xl p-4 lifeos-surface-panel" onToggle={event => setRollingOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer text-xl font-bold">Rolling plan and preferences</summary>
      {rollingOpen && <Suspense fallback={<p role="status">Opening the rolling planner…</p>}>
        <RollingPlanning key={dayKey} state={state} snapshot={snapshot} row={row} busy={busy} save={save} />
      </Suspense>}
    </details>
    <PriorityReview workspace={workspace} state={state} />
    {hasPlan && <ScenarioComparison key={dayKey} snapshot={snapshot} baseline={recommended} mode={mode} />}
  </div>;
}
