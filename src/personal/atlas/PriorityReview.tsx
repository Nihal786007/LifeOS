import { useEffect, useRef, useState } from "react";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import { AtlasSignal } from "../../components/atlas/AtlasSignal";
import { localPriorityExecutor, prepareLocalPriority, priorityApproval, priorityReferences, type PriorityPreview } from "../../atlas/prime/localPriorityAction";
import type { AtlasCanonicalState } from "../../atlas/state/types";
import type { TaskPriority } from "../../shared/types";
import { useWorkspace } from "../../workspace/workspaceContext";
import type { PersonalWorkspace } from "../personalRegistry";

export function PriorityReview({ workspace, state }: { workspace: PersonalWorkspace; state: AtlasCanonicalState }) {
  const scope = useWorkspace();
  const lifetime = useRef(false);
  const pending = useRef(false);
  const [selected, setSelected] = useState("");
  const [priority, setPriority] = useState<TaskPriority>("high");
  const [preview, setPreview] = useState<PriorityPreview>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const tasks = state.tasks.filter(task => !task.completed).slice(0, 500);
  useEffect(() => { lifetime.current = true; return () => { lifetime.current = false; }; }, []);
  const current = () => lifetime.current && scope.isCurrent();
  async function prepare() {
    if (pending.current || !current() || uncertain) return;
    pending.current = true;
    setBusy(true);
    setNotice("");
    setConfirmed(false);
    try {
      const result = await prepareLocalPriority(workspace.taskRepository, scope, Number(selected), priority, Date.now());
      if (!current()) return;
      setPreview(result ?? undefined);
      if (!result) setNotice("That task is complete, missing, or already has the selected priority.");
    } catch {
      if (current()) setNotice("ATLAS could not read a current task snapshot. Review Tasks and try again.");
    } finally {
      pending.current = false;
      if (current()) setBusy(false);
    }
  }
  async function approve() {
    if (!preview || pending.current || !current()) return;
    pending.current = true;
    setBusy(true);
    setNotice("");
    const references = priorityReferences(state.tasks);
    try {
      const result = await localPriorityExecutor(workspace.taskRepository, scope, current, preview).executeApprovedAction({
        proposal: preview.proposal, approval: priorityApproval(preview, new Date().toISOString()), snapshot: references,
        executionScope: { ownerUserId: scope.key, isCurrent: current, readSnapshot: () => references },
      });
      if (!current()) return;
      if (result.status === "executed" && result.outcome?.operation.status === "succeeded" &&
          result.outcome.operation.confirmation === "local-persisted") {
        setConfirmed(true);
        setNotice("Task priority saved on this device.");
      }
      else if (result.status === "rejected") setNotice("Nothing was applied. The task or review may have changed. Review the latest task before preparing another change.");
      else {
        setUncertain(true);
        setNotice("The save could not be confirmed. Open Tasks and check the saved priority before trying again.");
      }
    } catch {
      if (current()) {
        setUncertain(true);
        setNotice("The save could not be confirmed. Open Tasks and check the saved priority before trying again.");
      }
    } finally {
      pending.current = false;
      if (current()) { setBusy(false); setPreview(undefined); }
    }
  }
  return <Card className="space-y-3">
    <h2 className="flex items-center gap-2 text-xl font-bold">
      <AtlasSignal compact state={busy ? "working" : preview ? "approval" : uncertain ? "unavailable" : confirmed ? "confirmed" : "ready"} />
      Review a task adjustment
    </h2>
    <p className="text-sm text-lifeos-text-secondary">ATLAS can change the priority of one open task after you review it. Moving deadlines, changing commitments, and applying a whole plan are manual.</p>
    {preview ? <section aria-label="Exact priority preview" className="space-y-3 rounded-xl p-3 lifeos-surface-panel">
      <p className="break-words font-semibold">{preview.task.title} · Task {preview.task.id}</p>
      <p>Priority from {preview.task.before} to {preview.task.after}</p>
      <p className="text-sm text-lifeos-text-secondary">Permission required for one Task update. Its deadline, links, completion and XP stay as saved. This review expires in five minutes or when Tasks change.</p>
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy} onClick={() => void approve()}>{busy ? "Confirming save…" : "Approve priority change"}</Button>
        <Button disabled={busy} variant="secondary" onClick={() => { setPreview(undefined); setNotice("Review cancelled. Nothing was applied."); }}>Cancel review</Button>
      </div>
    </section> : tasks.length > 0 && !uncertain && <form className="space-y-3" onSubmit={event => { event.preventDefault(); void prepare(); }}>
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <label>Task to adjust<select className="lifeos-field mt-1 block w-full min-w-0" value={selected} onChange={event => setSelected(event.target.value)}>
          <option value="">Choose an open task</option>
          {tasks.map(task => <option key={task.id} value={task.id}>{task.title} ({task.priority})</option>)}
        </select></label>
        <label>Proposed priority<select className="lifeos-field mt-1 block w-full" value={priority} onChange={event => setPriority(event.target.value as TaskPriority)}>
          <option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option>
        </select></label>
      </div>
      <Button type="submit" disabled={busy || !selected}>Preview priority change</Button>
    </form>}
    {notice && <p role="status" className="text-sm">{notice}</p>}
  </Card>;
}
