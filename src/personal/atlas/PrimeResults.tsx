import { useMemo, useState } from "react";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import { compareScenario, type GoalAssessment, type GoalStatus, type PrimeScenario } from "../../atlas/prime/decisionSupport";
import type { LifeSnapshot } from "../../atlas/prime/lifeSnapshot";
import type { PrimeSchedule, ScheduleMode, UnscheduledReason } from "../../atlas/prime/scheduler";
import { clockLabel, parseClock } from "../../atlas/prime/lifeSnapshot";

const reasons: Record<UnscheduledReason, string> = {
  estimate: "Needs an estimate", deadline: "Review the saved deadline", dependency: "Prerequisite is still open",
  cycle: "Dependency loop or blocked by one", capacity: "No remaining capacity or suitable window", delayed: "Delayed outside this untimed plan",
};
const goalStatus: Record<GoalStatus, string> = {
  fits: "Fits under today’s assumptions", "capacity-constrained": "Capacity constrained",
  "deadline-at-risk": "Deadline at risk", blocked: "Blocked by a dependency", insufficient: "More information needed",
};

export function GoalResults({ goals }: { goals: readonly GoalAssessment[] }) {
  if (!goals.length) return <p className="text-sm text-lifeos-text-secondary">No active goals to assess.</p>;
  return <ul className="space-y-2">
    {goals.map(({ goal, status, reasons, options }) => <li className="rounded-xl p-3 lifeos-surface-panel" key={goal.id}>
      <details>
        <summary className="cursor-pointer break-words font-semibold">
          {goal.label}<span className="ml-2 text-sm font-normal text-lifeos-text-secondary">{goalStatus[status]}</span>
        </summary>
        {goal.deadline && <p className="mt-2 text-sm">Saved goal deadline {goal.deadline}</p>}
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-lifeos-text-secondary">
          {[...reasons, ...options].map(text => <li key={text}>{text}</li>)}
        </ul>
      </details>
    </li>)}
  </ul>;
}

export function ScheduleResults({ plan }: { plan: PrimeSchedule }) {
  const [showAll, setShowAll] = useState(false);
  if (plan.kind === "ranked" || plan.kind === "conflicted") return <>
    <p className="text-sm text-lifeos-text-secondary">{plan.kind === "conflicted"
      ? "ATLAS withheld the schedule until the conflicting inputs are reviewed."
      : "Add available minutes or time windows to see what fits. Here is the current priority order."}</p>
    {plan.errors.length > 0 && <ul className="list-disc pl-5 text-sm" role="alert">{plan.errors.map(text => <li key={text}>{text}</li>)}</ul>}
    {plan.order.length > 0 && <ol className="list-decimal pl-5">{plan.order.slice(0, 5).map(item =>
      <li className="break-words" key={item.key}>{item.label}</li>)}</ol>}
  </>;
  return <>
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
      {[[plan.capacity, "Available for work and breaks"], [plan.protectedMinutes, "Taken by commitments"], [plan.remaining, "Unassigned minutes"]].map(([value, label]) =>
        <div className="rounded-xl p-3 lifeos-surface-panel" key={label}><p className="text-xl font-bold">{value}</p>
          <p className="text-sm text-lifeos-text-secondary">{label}</p></div>)}
    </div>
    {plan.shortfall !== null && plan.shortfall > 0 && <p className="text-sm font-semibold">Known work needs at least {plan.shortfall} more minutes.</p>}
    {plan.kind === "budget" && <p className="text-sm text-lifeos-text-secondary">This plan fits a minute budget. Add time windows when you want clock times.</p>}
    {plan.reserved.length > 0 && <details>
      <summary className="cursor-pointer font-semibold">Protected commitments ({plan.reserved.length})</summary>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">{plan.reserved.map((entry, i) =>
        <li className="break-words" key={i}>{clockLabel(entry.start)}–{clockLabel(entry.end)} · {entry.label}{entry.activity && " · Linked activity reserved here"}</li>)}</ul>
    </details>}
    {plan.scheduled.length ? <ol className="space-y-2">
      {plan.scheduled.map(({ item, minutes, breaks, sessions }) => <li className="min-w-0 rounded-xl p-3 lifeos-surface-panel" key={item.key}>
        <p className="break-words font-semibold">{item.label}</p>
        <p className="text-sm text-lifeos-text-secondary">{minutes} min reserved{breaks > 0 && ` + ${breaks} min breaks`}
          {item.deadline && ` · Due ${item.deadline}`}</p>
        {sessions.length > 0 && <p className="mt-1 text-sm">{sessions.map(session => `${clockLabel(session.start)}–${clockLabel(session.end)}`).join(", ")}</p>}
      </li>)}
    </ol> : <p className="text-sm text-lifeos-text-secondary">No estimated open work fits the current inputs.</p>}
    {plan.unscheduled.length > 0 && <div>
      <h3 className="font-semibold">Left open ({plan.unscheduled.length})</h3>
      <ul className="mt-2 space-y-1 text-sm">
        {plan.unscheduled.slice(0, showAll ? undefined : 6).map(({ item, reason }) => <li className="break-words" key={item.key}>{item.label} · {reasons[reason]}</li>)}
      </ul>
      {plan.unscheduled.length > 6 && <Button variant="ghost" onClick={() => setShowAll(!showAll)}>{showAll ? "Show fewer" : "Show all open items"}</Button>}
    </div>}
  </>;
}

type ScenarioType = PrimeScenario["kind"];
const choices: Record<ScenarioType, string> = {
  capacity: "Less available time", urgent: "New urgent work", priority: "Change a task’s priority",
  deadline: "Move a deadline earlier", delay: "Delay a task", estimate: "Change an effort estimate", commitment: "Add a fixed commitment",
};
const field = "lifeos-field mt-1 block w-full min-w-0";
const onlyAmount = new Set<ScenarioType>(["capacity", "urgent", "estimate"]);
const usesTask = new Set<ScenarioType>(["priority", "deadline", "delay", "estimate"]);

export function ScenarioComparison({ snapshot, baseline, mode }: { snapshot: LifeSnapshot; baseline: PrimeSchedule; mode?: ScheduleMode }) {
  const [kind, setKind] = useState<ScenarioType>("capacity");
  const [task, setTask] = useState<`task:${number}`>("task:0");
  const [amount, setAmount] = useState("");
  const [title, setTitle] = useState("");
  const [deadline, setDeadline] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [priority, setPriority] = useState<"high" | "medium" | "low">("high");
  const [scenario, setScenario] = useState<PrimeScenario>();
  const comparison = useMemo(() => scenario ? compareScenario(snapshot, baseline, scenario, mode) : undefined,
    [snapshot, baseline, scenario, mode]);
  function compare() {
    const minutes = amount.trim() ? Number(amount) : NaN;
    if (kind === "capacity") setScenario({ kind, minutes });
    else if (kind === "urgent") setScenario({ kind, title, minutes });
    else if (kind === "commitment") setScenario({ kind, commitment: { label: title, start: parseClock(start),
      end: parseClock(end), kind: "fixed", activity: null } });
    else if (kind === "priority") setScenario({ kind, task, priority });
    else if (kind === "deadline") setScenario({ kind, task, deadline });
    else if (kind === "delay") setScenario({ kind, task, start: parseClock(start) });
    else setScenario({ kind, task, minutes });
  }
  return <Card className="space-y-4">
    <div><h2 className="text-xl font-bold">What if?</h2>
      <p className="mt-1 text-sm text-lifeos-text-secondary">Compare a temporary change with today’s recommended plan. Nothing here is saved or applied to your tasks.</p></div>
    <form className="space-y-3" onSubmit={event => { event.preventDefault(); compare(); }}>
      <label className="block">Change to compare<select className={field} value={kind}
        onChange={event => { setKind(event.target.value as ScenarioType); setScenario(undefined); setAmount(""); }}>
        {Object.entries(choices).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      {usesTask.has(kind) && <label className="block">Task to compare<select className={field} value={task}
        onChange={event => setTask(event.target.value as `task:${number}`)}>
        <option value="task:0">Choose a task</option>
        {snapshot.derived.activities.filter(item => item.source === "task").slice(0, 500).map(item =>
          <option key={item.key} value={item.key}>{item.label}</option>)}
      </select></label>}
      {onlyAmount.has(kind) && <label className="block">{kind === "capacity" ? "New available minutes" : "Estimated minutes"}
        <input type="number" className={field} min={kind === "capacity" ? 0 : 1} max="1440" step="1" required
          value={amount} onChange={event => setAmount(event.target.value)} /></label>}
      {(kind === "urgent" || kind === "commitment") && <label className="block">Name<input className={field} required maxLength={120}
        value={title} onChange={event => setTitle(event.target.value)} /></label>}
      {kind === "priority" && <label className="block">Scenario priority<select className={field} value={priority}
        onChange={event => setPriority(event.target.value as typeof priority)}>
        <option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option>
      </select></label>}
      {kind === "deadline" && <label className="block">Earlier deadline<input className={field} type="date" required value={deadline}
        onChange={event => setDeadline(event.target.value)} /></label>}
      {(kind === "delay" || kind === "commitment") && <label className="block">
        {kind === "delay" ? "Earliest time (24:00 for tomorrow)" : "Commitment start"}
        <input className={field} placeholder="16:30" required maxLength={5} value={start} onChange={event => setStart(event.target.value)} />
      </label>}
      {kind === "commitment" && <label className="block">Commitment end<input className={field} placeholder="17:00" required
        maxLength={5} value={end} onChange={event => setEnd(event.target.value)} /></label>}
      <div className="flex flex-wrap gap-2"><Button type="submit">Compare scenario</Button>
        {scenario && <Button variant="ghost" type="button" onClick={() => setScenario(undefined)}>Clear comparison</Button>}</div>
    </form>
    {comparison?.kind === "invalid" && <p role="status" className="text-sm">{comparison.message}</p>}
    {comparison?.kind === "comparison" && <section className="space-y-3" aria-label="Scenario comparison">
      <h3 className="font-semibold">Temporary plan · {scenario && choices[scenario.kind]}</h3>
      <p role="status" className="text-sm">{comparison.deferred.length} moved out of the plan · {comparison.gained.length} added</p>
      {comparison.deferred.length > 0 && <p className="break-words text-sm">Deferred: {comparison.deferred.map(item => item.label).join(", ")}</p>}
      {comparison.deadlinePressure.length > 0 && <p className="break-words text-sm">Review deadlines: {
        comparison.deadlinePressure.map(item => `${item.label} (${item.deadline})`).join(", ")}</p>}
      {comparison.affectedGoals.length > 0 && <p className="break-words text-sm">Affected goals: {comparison.affectedGoals.map(goal => goal.label).join(", ")}</p>}
      <ScheduleResults plan={comparison.schedule} />
    </section>}
  </Card>;
}
