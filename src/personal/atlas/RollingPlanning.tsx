import { useMemo, useState } from "react";
import { buildRollingPlan, compareRollingPlans, rollingDates, simulateReducedDay, type RollingPlan } from "../../atlas/prime/rollingPlan";
import type { LifeSnapshot, PrimeClock } from "../../atlas/prime/lifeSnapshot";
import type { PlanningInputRow, PlanningInputs } from "../../atlas/prime/planningInputs";
import type { AtlasCanonicalState } from "../../atlas/state/types";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import { CapacityForm } from "./PrimeInputForms";
import { ScheduleResults } from "./PrimeResults";

type Save = (revision: number, inputs: PlanningInputs) => Promise<boolean>;
type Draft = { date: PrimeClock; row: PlanningInputRow };
function DayResult({ day, focused }: { day: RollingPlan["days"][number]; focused: boolean }) {
  const [open, setOpen] = useState(false);
  return <details className="space-y-2 rounded-xl p-3 lifeos-surface-panel" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer break-words font-semibold">
      <time dateTime={day.date}>{day.date}</time>{focused && " · Today"} · {day.status === "unknown" ? "Availability unknown"
        : day.plan?.kind === "conflicted" ? "Review constraints"
          : day.plan?.scheduled.length ? `${day.plan.scheduled.length} activities fit` : "No work allocated"}
    </summary>
    {open && (day.plan ? <ScheduleResults plan={day.plan} /> :
      <p className="text-sm text-lifeos-text-secondary">Confirm minutes or time windows for this date before ATLAS can assign work.</p>)}
  </details>;
}

export default function RollingPlanning({ state, snapshot, row, busy, save }: {
  state: AtlasCanonicalState; snapshot: LifeSnapshot; row: PlanningInputRow; busy: boolean; save: Save;
}) {
  const [draft, setDraft] = useState<Draft>();
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set());
  const [preview, setPreview] = useState<"shorter-first" | "recommended">();
  const [scenario, setScenario] = useState<{ date: string; minutes: number }>();
  const [minutes, setMinutes] = useState("");
  const dateOptions = useMemo(() => rollingDates(snapshot.clock.date, snapshot.clock.zone), [snapshot.clock.date, snapshot.clock.zone]);
  const [picked, setPicked] = useState("");
  const selected = dateOptions.slice(1).find(day => day.date === picked) ?? dateOptions[1];
  const preference = row.inputs.orderPreference;
  const currentMode = preference?.enabled ? "shorter-first" : "recommended";
  const result = useMemo(() => buildRollingPlan(state, snapshot, row.inputs), [state, snapshot, row]);
  const alternative = useMemo(() => preview ? buildRollingPlan(state, snapshot, row.inputs, preview) : undefined, [state, snapshot, row, preview]);
  const moved = alternative ? compareRollingPlans(result, alternative).changed.length : 0;
  const reduced = useMemo(() => scenario && simulateReducedDay(state, snapshot, row.inputs, result, scenario.date, scenario.minutes),
    [scenario, state, snapshot, row, result]);
  const revised = alternative ? result.unscheduled.filter(item => alternative.placements.has(item.key)).map(item => item.label) : [];
  const displaced = alternative ? alternative.unscheduled.filter(item => result.placements.has(item.key)).map(item => item.label) : [];
  const weeklyDates = new Set(dateOptions.map(day => day.date));
  const older = (row.inputs.futureDays ?? []).filter(day => !weeklyDates.has(day.date) || day.zone !== snapshot.clock.zone);
  const findings = result.findings.filter(finding => !dismissed.has(finding.id));
  const goals = snapshot.verified.goals.map(goal => {
    const items = snapshot.derived.activities.filter(item => item.goalId === goal.id && item.source === "task");
    const planned = items.filter(item => result.placements.has(item.key));
    return { goal, total: items.length, planned: planned.length,
      late: planned.filter(item => goal.deadline && result.placements.get(item.key)! > goal.deadline).length };
  });
  async function remember(enabled: boolean) {
    if (await save(row.revision, { ...row.inputs, orderPreference: { order: "shorter-first", enabled } })) setPreview(undefined);
  }
  async function reset() {
    const next = { ...row.inputs };
    delete next.orderPreference;
    if (await save(row.revision, next)) setPreview(undefined);
  }
  function openDay() {
    setDraft({ date: selected, row: { ...row, inputs: { ...row.inputs, day:
      row.inputs.futureDays?.find(day => day.date === selected.date && day.zone === selected.zone) ?? null } } });
  }
  return <div className="min-w-0 space-y-4">
    <Card className="space-y-3">
      <h3 className="text-lg font-bold">Personal preferences</h3>
      <p className="text-sm text-lifeos-text-secondary">{preference?.enabled ? "Shorter work is tried first within the same urgency level. Deadlines and protected time still control what fits."
        : preference ? "Shorter-work preference is saved and turned off." : "No task-order preference saved. ATLAS uses the existing priority order."}</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => setPreview(currentMode === "recommended" ? "shorter-first" : "recommended")}>Try another order</Button>
        {preference && <Button variant="secondary" disabled={busy} onClick={() => void remember(!preference.enabled)}>
          {preference.enabled ? "Disable preference" : "Enable preference"}</Button>}
        {preference && <Button variant="ghost" disabled={busy} onClick={() => void reset()}>Reset ordering preference</Button>}
      </div>
      {alternative && <section aria-label="Temporary order comparison" className="space-y-2 rounded-xl p-3 lifeos-surface-panel">
        <p role="status">{moved ? `${moved} task placements change with this order.` : "This order makes no difference to the confirmed placements."}</p>
        {displaced.length > 0 && <p className="break-words text-sm">Would leave open {displaced.slice(0, 6).join(", ")}</p>}
        {revised.length > 0 && <p className="break-words text-sm">Could now fit {revised.slice(0, 6).join(", ")}</p>}
        <p className="text-sm text-lifeos-text-secondary">The confirmed days and commitments are unchanged in this preview.</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setPreview(undefined)}>Dismiss comparison</Button>
          {preview === "shorter-first" && <Button disabled={busy} onClick={() => void remember(true)}>Remember shorter work first</Button>}
        </div>
      </section>}
    </Card>
    <Card className="space-y-3">
      <h3 className="text-lg font-bold">Seven-day plan</h3>
      <p className="text-sm text-lifeos-text-secondary">Each day uses its own confirmed availability in {snapshot.clock.zone}. This plan carries whole tasks forward and preserves deadlines and prerequisites.</p>
      <div className="grid items-end gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
        <label className="min-w-0">Future date<select className="lifeos-field mt-1 block w-full" value={selected.date}
          onChange={event => setPicked(event.target.value)}>
          {dateOptions.slice(1).map(day => <option key={day.date} value={day.date}>{day.date}</option>)}
        </select></label>
        <Button variant="secondary" disabled={!!draft} onClick={openDay}>Confirm future availability</Button>
      </div>
      {draft && <section aria-label="Confirm future availability" className="space-y-2 rounded-xl p-3 lifeos-surface-panel">
        <h4 className="font-semibold">{draft.date.date}</h4>
        <CapacityForm future initial={draft.row} snapshot={{ ...snapshot, clock: draft.date }} busy={busy}
          close={() => setDraft(undefined)} save={(revision, values) => {
            const futureDays = (values.futureDays ?? []).filter(day => day.date !== draft.date.date);
            return save(revision, { ...values, futureDays: values.day ? [...futureDays, values.day] : futureDays, day: row.inputs.day });
          }} />
      </section>}
      {older.length > 0 && <details><summary className="cursor-pointer font-semibold">Saved days outside this view</summary>
        <ul className="space-y-1">{older.map(day => <li className="flex flex-wrap items-center gap-2" key={day.date}>
          {day.date} ({day.zone})
          <Button variant="ghost" disabled={busy} onClick={() => void save(row.revision, { ...row.inputs,
            futureDays: row.inputs.futureDays?.filter(entry => entry.date !== day.date) })}>Remove saved day {day.date}</Button>
        </li>)}</ul>
      </details>}
      <div className="space-y-2">
        {result.days.map((day, index) => <DayResult day={day} focused={index === 0} key={day.date} />)}
      </div>
      <p className="text-sm">{result.placements.size} tasks allocated · {result.unscheduled.length} tasks left open · {result.reserved.size} linked reservations</p>
      <details className="space-y-3 rounded-xl p-3 lifeos-surface-panel">
        <summary className="cursor-pointer font-semibold">What if this day has less time?</summary>
        <form className="grid items-end gap-2 sm:grid-cols-[minmax(0,1fr)_auto]" onSubmit={event => {
          event.preventDefault(); setScenario({ date: selected.date, minutes: Number(minutes) });
        }}>
          <label className="min-w-0">Reduced minutes for {selected.date}
            <input className="lifeos-field mt-1 block w-full" type="number" min="0" max="1440" required value={minutes}
              onChange={event => setMinutes(event.target.value)} /></label>
          <Button type="submit" variant="secondary">Compare reduced time</Button>
          {scenario && <Button type="button" variant="ghost" onClick={() => setScenario(undefined)}>Clear time comparison</Button>}
        </form>
        {scenario && !reduced && <p role="status">Confirm this date first and enter fewer minutes than its current budget.</p>}
        {scenario && reduced && <div className="space-y-1 text-sm" role="status">
          <p>{scenario.date} with {scenario.minutes} minutes · {reduced.changed.length} task placements change.</p>
          {reduced.deferred.length > 0 && <p className="break-words">Would leave open {reduced.deferred.slice(0, 6).map(item => item.label).join(", ")}.</p>}
          {reduced.additionalDeadlinePressure.length > 0 && <p className="break-words">Additional deadline pressure for {
            reduced.additionalDeadlinePressure.slice(0, 6).map(item => `${item.label} (${item.deadline})`).join(", ")}.</p>}
          <p>Protected commitments and saved inputs are unchanged.</p>
        </div>}
      </details>
      {result.unscheduled.length > 0 && <details><summary className="cursor-pointer font-semibold">Work left open</summary>
        <ul className="mt-2 list-disc pl-5 text-sm">{result.unscheduled.slice(0, 15).map(item => <li className="break-words" key={item.key}>
          {item.label}{item.deadline && ` · Due ${item.deadline}`}
        </li>)}</ul>
        {result.unscheduled.length > 15 && <p className="text-sm">First 15 shown. Review the full list in Tasks.</p>}
      </details>}
    </Card>
    <Card className="space-y-3">
      <h3 className="text-lg font-bold">Recommendations to review</h3>
      <p className="text-sm text-lifeos-text-secondary">Updates as your confirmed time and saved work change while this plan is open.</p>
      {findings.length === 0 && <p className="text-sm">No active recommendations to review here.</p>}
      {findings.map(finding => <div key={finding.id} className="space-y-2 rounded-xl p-3 lifeos-surface-panel">
        <h4 className="font-semibold">{finding.title}</h4>
        <p className="text-sm">{finding.detail}</p>
        <Button variant="ghost" onClick={() => setDismissed(new Set([...dismissed, finding.id]))}>Dismiss {finding.title.toLowerCase()}</Button>
      </div>)}
      {dismissed.size > 0 && <Button variant="secondary" onClick={() => setDismissed(new Set())}>Show dismissed recommendations</Button>}
      {goals.length > 0 && <details><summary className="cursor-pointer font-semibold">Goal coverage across confirmed days</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">{goals.map(({ goal, planned, total, late }) => <li className="break-words" key={goal.id}>
          {goal.label} · {planned - late}/{total} open tasks allocated{goal.deadline && ` by ${goal.deadline}`}.
          {late > 0 && ` ${late} fit only after the goal deadline.`}
          {planned < total && " Review available days, prerequisites, estimates, or milestone scope."}
        </li>)}</ul>
      </details>}
    </Card>
  </div>;
}
