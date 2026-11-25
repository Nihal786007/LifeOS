import { useState } from "react";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import type { LifeSnapshot, PrimeActivity } from "../../atlas/prime/lifeSnapshot";
import { clockLabel, parseClock } from "../../atlas/prime/lifeSnapshot";
import {
  validCapacityDay, validEffort, type ActivityKey, type Commitment, type PlanningInputRow, type PlanningInputs,
} from "../../atlas/prime/planningInputs";

type Save = (revision: number, inputs: PlanningInputs) => Promise<boolean>;
const field = "lifeos-field mt-1 block w-full min-w-0";
const numberOr = (value: string, defaultValue: number | null) => value.trim() ? Number(value) : defaultValue;
type WindowDraft = { start: string; end: string };
type CommitmentDraft = WindowDraft & Pick<Commitment, "label" | "kind" | "activity">;
const windowDraft = (window: { start: number; end: number }) => ({ start: clockLabel(window.start), end: clockLabel(window.end) });
const readWindow = ({ start, end }: WindowDraft) => ({ start: parseClock(start), end: parseClock(end) });

function WindowFields({ value, label, onChange }: { value: WindowDraft; label: string; onChange(value: WindowDraft): void }) {
  return <div className="grid min-w-0 grid-cols-2 gap-2">
    <label>{label} start<input className={field} inputMode="text" placeholder="09:00" maxLength={5}
      value={value.start} onChange={event => onChange({ ...value, start: event.target.value })} /></label>
    <label>{label} end<input className={field} inputMode="text" placeholder="17:00" maxLength={5}
      value={value.end} onChange={event => onChange({ ...value, end: event.target.value })} /></label>
  </div>;
}

export function CapacityForm({ initial, snapshot, busy, save, close, future = false }: {
  initial: PlanningInputRow; snapshot: LifeSnapshot; busy: boolean; save: Save; close(): void; future?: boolean;
}) {
  const { clock } = snapshot;
  const saved = initial.inputs.day;
  const current = saved?.date === clock.date && saved.zone === clock.zone ? saved : null;
  const [available, setAvailable] = useState(String(current?.minutes ?? ""));
  const [buffer, setBuffer] = useState(String(initial.inputs.bufferMinutes));
  const [breaks, setBreaks] = useState(String(initial.inputs.breakMinutes));
  const [windows, setWindows] = useState<WindowDraft[]>(() => current?.windows.map(windowDraft) ?? []);
  const [commitments, setCommitments] = useState<CommitmentDraft[]>(() => current?.commitments.map(entry => ({
    ...windowDraft(entry), label: entry.label, kind: entry.kind, activity: entry.activity,
  })) ?? []);
  const [error, setError] = useState("");
  const changeWindow = (index: number, value: WindowDraft) => setWindows(windows.map((entry, i) => i === index ? value : entry));
  const changeCommitment = (index: number, value: CommitmentDraft) =>
    setCommitments(commitments.map((entry, i) => i === index ? value : entry));
  async function submit() {
    const day = { date: clock.date, zone: clock.zone, minutes: numberOr(available, null),
      windows: windows.map(readWindow), commitments: commitments.map(item => ({ ...item, ...readWindow(item) })) };
    if (!validCapacityDay(day)) {
      setError("Check the minute budget and use 24-hour times with each end after its start. Use a distinct activity for each reservation.");
      return;
    }
    setError("");
    if (await save(initial.revision, { ...initial.inputs, day, bufferMinutes: Number(buffer), breakMinutes: Number(breaks) })) close();
  }
  return <form className="space-y-4" onSubmit={event => { event.preventDefault(); void submit(); }}>
    <label className="block font-semibold">{future ? "Available minutes for this day" : "Available minutes today"}
      <input className={field} type="number" min="0" max="1440" step="1" value={available}
        onChange={event => setAvailable(event.target.value)} placeholder="For example, 180" />
    </label>
    <p className="text-sm text-lifeos-text-secondary">Enter the time available before subtracting commitments. Leave this blank to use time windows alone.</p>
    <details className="rounded-xl p-3 lifeos-surface-panel">
      <summary className="cursor-pointer font-semibold">Time windows, commitments and breaks</summary>
      <p className="mt-2 text-sm text-lifeos-text-secondary">Use 24-hour times in {clock.zone}. A commitment can protect an appointment, an activity, or an event you confirmed yourself.</p>
      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label>Buffer minutes<input className={field} type="number" min="0" max="1440" step="1" required value={buffer}
          onChange={event => setBuffer(event.target.value)} /></label>
        <label>Break minutes after each session<input className={field} type="number" min="0" max="120" step="1" required value={breaks}
          onChange={event => setBreaks(event.target.value)} /></label>
      </div>
      <h3 className="mt-4 font-semibold">Available windows</h3>
      {windows.map((window, index) => <div key={index} className="mt-2 flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1"><WindowFields value={window} label={`Window ${index + 1}`} onChange={value => changeWindow(index, value)} /></div>
        <Button type="button" variant="ghost" onClick={() => setWindows(windows.filter((_, i) => i !== index))}>Remove window {index + 1}</Button>
      </div>)}
      <Button className="mt-2" type="button" variant="secondary" disabled={windows.length >= 12}
        onClick={() => setWindows([...windows, { start: "", end: "" }])}>Add time window</Button>
      <h3 className="mt-4 font-semibold">Commitments</h3>
      {commitments.map((entry, index) => <fieldset key={index} className="mt-2 space-y-2 rounded-xl border border-lifeos-border p-3">
        <legend>Commitment {index + 1}</legend>
        <label className="block">Name<input maxLength={120} className={field} value={entry.label}
          onChange={event => changeCommitment(index, { ...entry, label: event.target.value })} /></label>
        <label className="block">Kind<select className={field} value={entry.kind}
          onChange={event => changeCommitment(index, { ...entry, kind: event.target.value as Commitment["kind"] })}>
          <option value="fixed">Fixed appointment</option><option value="protected">Protected personal time</option>
          <option value="event">Confirmed event</option>
        </select></label>
        <WindowFields value={entry} label={`Commitment ${index + 1}`} onChange={value => changeCommitment(index, { ...entry, ...value })} />
        <label className="block">Already covers a task or habit<select className={field} value={entry.activity ?? ""}
          onChange={event => changeCommitment(index, { ...entry, activity: (event.target.value || null) as ActivityKey | null })}>
          <option value="">Separate commitment</option>
          {entry.activity && !snapshot.derived.activities.some(item => item.key === entry.activity) &&
            <option value={entry.activity}>Previously linked activity</option>}
          {snapshot.derived.activities.slice(0, 500).map(item => <option key={item.key} value={item.key}>{item.label}</option>)}
        </select></label>
        <Button type="button" variant="ghost" onClick={() => setCommitments(commitments.filter((_, i) => i !== index))}>Remove commitment {index + 1}</Button>
      </fieldset>)}
      <Button className="mt-2" type="button" variant="secondary" disabled={commitments.length >= 30}
        onClick={() => setCommitments([...commitments, { start: "", end: "", label: "", kind: "fixed", activity: null }])}>Add commitment</Button>
    </details>
    {error && <p role="alert" className="text-lifeos-danger">{error}</p>}
    <div className="flex flex-wrap gap-2"><Button type="submit" disabled={busy}>{future ? "Save confirmed day" : "Save day plan inputs"}</Button>
      <Button type="button" variant="ghost" onClick={close}>Cancel</Button></div>
  </form>;
}

function EffortForm({ item, activities, row, busy, save, close }: {
  item: PrimeActivity; activities: readonly PrimeActivity[]; row: PlanningInputRow; busy: boolean; save: Save; close(): void;
}) {
  const [minimum, setMinimum] = useState(String(item.effort?.minimum ?? ""));
  const [maximum, setMaximum] = useState(String(item.effort?.maximum ?? ""));
  const [split, setSplit] = useState(item.effort?.split ?? false);
  const [dependsOn, setDependsOn] = useState(item.effort?.dependsOn ?? []);
  const [prerequisite, setPrerequisite] = useState("");
  const [error, setError] = useState("");
  const key = item.key as ActivityKey;
  async function submit(remove = false) {
    const effort = { activity: key, minimum: Number(minimum), maximum: Number(maximum || minimum), split, dependsOn };
    if (!remove && !validEffort(effort)) { setError("Enter a positive estimate. The upper estimate must be at least the lower estimate."); return; }
    const other = row.inputs.effort.filter(entry => entry.activity !== key);
    if (await save(row.revision, { ...row.inputs, effort: remove ? other : [...other, effort] })) close();
  }
  const choices = activities.filter(entry => entry.source === "task" && entry.key !== item.key && !dependsOn.includes(Number(entry.key.slice(5))));
  return <form className="space-y-3" onSubmit={event => { event.preventDefault(); void submit(); }}>
    <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
      <label>Estimated minutes<input className={field} type="number" min="1" max="1440" step="1" required
        value={minimum} onChange={event => setMinimum(event.target.value)} /></label>
      <label>Upper estimate (optional)<input className={field} type="number" min="1" max="1440" step="1"
        value={maximum} onChange={event => setMaximum(event.target.value)} /></label>
    </div>
    <label className="flex gap-2"><input type="checkbox" checked={split} onChange={event => setSplit(event.target.checked)} />
      Can be split into sessions</label>
    <details className="rounded-xl p-3 lifeos-surface-panel">
      <summary className="cursor-pointer font-semibold">Prerequisites</summary>
      <p className="mt-2 text-sm text-lifeos-text-secondary">A prerequisite must be complete or scheduled earlier in the same plan.</p>
      <ul className="space-y-1">
        {dependsOn.map(id => <li key={id} className="flex flex-wrap items-center gap-2">
          <span>{activities.find(entry => entry.key === `task:${id}`)?.label ?? "Saved prerequisite"}</span>
          <Button variant="ghost" type="button" onClick={() => setDependsOn(dependsOn.filter(value => value !== id))}>Remove prerequisite</Button>
        </li>)}
      </ul>
      <label className="mt-2 block">Choose a prerequisite<select className={field} value={prerequisite}
        onChange={event => setPrerequisite(event.target.value)}>
        <option value="">Choose an open task</option>
        {choices.map(entry => <option key={entry.key} value={entry.key.slice(5)}>{entry.label}</option>)}
      </select></label>
      <Button className="mt-2" type="button" variant="secondary" disabled={!prerequisite || dependsOn.length >= 12}
        onClick={() => { setDependsOn([...dependsOn, Number(prerequisite)]); setPrerequisite(""); }}>Add prerequisite</Button>
    </details>
    {error && <p role="alert" className="text-lifeos-danger">{error}</p>}
    <div className="flex flex-wrap gap-2">
      <Button type="submit" disabled={busy}>Save effort estimate</Button>
      {item.effort && <Button type="button" variant="ghost" disabled={busy} onClick={() => void submit(true)}>Remove estimate</Button>}
    </div>
  </form>;
}

export function PrimeInputForms({ snapshot, row, busy, save }: {
  snapshot: LifeSnapshot; row: PlanningInputRow; busy: boolean; save: Save;
}) {
  const [capacity, setCapacity] = useState<PlanningInputRow>();
  const [activity, setActivity] = useState("");
  const items = snapshot.derived.activities.slice(0, 500);
  const selected = items.find(item => item.key === activity);
  return <Card className="space-y-4">
    <div>
      <h2 className="text-xl font-bold">Available time and effort</h2>
      <p className="mt-1 text-sm text-lifeos-text-secondary">Day inputs apply only on {snapshot.clock.date} in {snapshot.clock.zone}. Effort estimates, the break and buffer settings are reusable.</p>
    </div>
    {capacity ? <CapacityForm initial={capacity} snapshot={snapshot} busy={busy} save={save} close={() => setCapacity(undefined)} />
      : <Button onClick={() => setCapacity(row)}>Set today’s capacity</Button>}
    {items.length > 0 && <div className="space-y-3">
      <label className="block text-sm font-semibold">Task or habit to estimate<select className={field} value={activity}
        onChange={event => setActivity(event.target.value)}>
        <option value="">Choose an activity</option>
        {items.map(item => <option key={item.key} value={item.key}>{item.label}{item.effort ? " (estimated)" : ""}</option>)}
      </select></label>
      {selected && <EffortForm item={selected} activities={items} row={row} busy={busy} save={save}
        key={selected.key + ":" + row.revision} close={() => setActivity("")} />}
    </div>}
  </Card>;
}
