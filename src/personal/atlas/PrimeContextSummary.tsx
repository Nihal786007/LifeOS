import { useMemo } from "react";
import Button from "../../components/ui/Button";
import { AtlasIntelligenceCoordinator } from "../../atlas/coordinator/atlasIntelligenceCoordinator";
import { assessGoals } from "../../atlas/prime/decisionSupport";
import { buildLifeSnapshot, primeClock } from "../../atlas/prime/lifeSnapshot";
import { scheduleDay } from "../../atlas/prime/scheduler";
import { useAtlasCanonicalState } from "../../atlas/state/useAtlasCanonicalState";
import type { PersonalWorkspace } from "../personalRegistry";
import { GoalResults } from "./PrimeResults";
import { usePrimePlanningInputs } from "./usePrimePlanningInputs";
import { usePrimeDate } from "./usePrimeDate";

export default function PrimeContextSummary({ workspace, page, onOpen }: {
  workspace: PersonalWorkspace; page: "planning" | "tasks"; onOpen(): void;
}) {
  const { current: state } = usePrimeDate(useAtlasCanonicalState());
  const { row, focus, problem } = usePrimePlanningInputs(workspace);
  const summary = useMemo(() => {
    if (!row) return null;
    const clock = primeClock(new Date(state.capturedAt));
    const report = new AtlasIntelligenceCoordinator().createReport(state);
    const snapshot = buildLifeSnapshot(state, report, null, row.inputs, clock, focus);
    const plan = scheduleDay(snapshot, row.inputs.orderPreference?.enabled ? "shorter-first" : "recommended");
    return { plan, goals: page === "planning" ? assessGoals(snapshot, plan) : [] };
  }, [row, state, focus, page]);
  if (problem || !summary) return <p role={problem ? "alert" : "status"}>
    {problem ? "ATLAS could not open today’s inputs." : "Preparing today’s context…"}
  </p>;
  const next = summary.plan.scheduled[0]?.item ?? summary.plan.order[0];
  return <div className="mt-3 space-y-3">
    {page === "planning" ? <GoalResults goals={summary.goals} /> : <p className="break-words text-sm text-lifeos-text-secondary">{
      summary.plan.scheduled.length && next ? `${next.label} fits in today’s plan.` :
        next ? `${next.label} leads the current priority order. Check capacity and estimates in ATLAS.` : "No open work to recommend."
    }</p>}
    <Button variant="secondary" onClick={onOpen}>Open ATLAS plan</Button>
  </div>;
}
