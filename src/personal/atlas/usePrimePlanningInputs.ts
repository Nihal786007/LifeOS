import { useEffect, useMemo, useRef, useState } from "react";
import type { LifeSnapshot } from "../../atlas/prime/lifeSnapshot";
import type { PlanningInputRow, PlanningInputs } from "../../atlas/prime/planningInputs";
import { localAtlasPlanningRepository } from "../../data/local/localAtlasPlanningRepository";
import { useWorkspace } from "../../workspace/workspaceContext";
import type { PersonalWorkspace } from "../personalRegistry";

export function usePrimePlanningInputs(workspace: PersonalWorkspace) {
  const scope = useWorkspace();
  const repo = useMemo(() => localAtlasPlanningRepository(workspace.database, scope), [workspace, scope]);
  const [row, setRow] = useState<PlanningInputRow>();
  const [focus, setFocus] = useState<LifeSnapshot["verified"]["activeFocus"]>();
  const [problem, setProblem] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  useEffect(() => {
    let mounted = true;
    let lastRead = 0;
    const active = () => mounted && scope.isCurrent();
    function refresh() {
      const ticket = ++lastRead;
      void repo.read().then(next => {
        if (!active() || ticket !== lastRead) return;
        setRow(previous => !previous || next.revision >= previous.revision ? next : previous);
        setProblem(false);
      }, () => { if (active() && ticket === lastRead) setProblem(true); });
      void workspace.focus.read(scope).then(value => {
        if (active() && ticket === lastRead) setFocus(value?.session ? { taskId: value.session.taskId, status: value.session.status } : undefined);
      }, () => { if (active() && ticket === lastRead) setFocus(undefined); });
    }
    const stop = repo.subscribe(refresh);
    const stopFocus = workspace.database.subscribe("focus-active-sessions", refresh);
    window.addEventListener("focus", refresh);
    refresh();
    return () => { mounted = false; stop(); stopFocus(); window.removeEventListener("focus", refresh); };
  }, [repo, workspace, scope]);
  async function save(revision: number, inputs: PlanningInputs) {
    if (pending.current || !scope.isCurrent()) return false;
    pending.current = true;
    setBusy(true);
    setMessage("");
    try {
      const saved = await repo.save(revision, inputs);
      if (!scope.isCurrent()) return false;
      setRow(previous => !previous || saved.revision >= previous.revision ? saved : previous);
      setMessage("Planning inputs saved in this workspace.");
      return true;
    } catch {
      if (scope.isCurrent()) setMessage("The inputs could not be saved. Check the values and reopen the latest inputs before trying again.");
      return false;
    } finally {
      pending.current = false;
      if (scope.isCurrent()) setBusy(false);
    }
  }
  return { row, focus, busy, message, problem, save };
}
