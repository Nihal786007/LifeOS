import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import Button from "../components/ui/Button";
import type { PersonalRegistry, PersonalSelection, PersonalWorkspace } from "./personalRegistry";
import { LocalStorageError } from "../data/local/localStorageError";

interface Props {
  registry: PersonalRegistry;
  renderWorkspace(workspace: PersonalWorkspace, selected: PersonalSelection): ReactNode;
  restore?: ReactNode;
}

type View = { phase: "loading" } | { phase: "error"; message: string } | { phase: "ready"; result: PersonalSelection };

export function PersonalStartup({ registry, renderWorkspace, restore }: Props) {
  const [view, setView] = useState<View>({ phase: "loading" });
  const [attempt, setAttempt] = useState({ index: 0, fresh: false });
  const opened = useRef<PersonalWorkspace | null>(null);

  useEffect(() => {
    let current = true;
    const work = attempt.fresh ? registry.startFresh() : registry.reopen();
    void work.then(result => {
      if (!current) { result.workspace?.close(); return; }
      opened.current = result.workspace;
      setView({ phase: "ready", result });
    }).catch(error => {
      if (current) setView({ phase: "error", message: error instanceof LocalStorageError
        ? error.message : "LifeOS could not open the saved workspace." });
    });
    return () => {
      current = false;
      opened.current?.close();
      opened.current = null;
    };
  }, [attempt, registry]);

  function load(fresh: boolean) {
    setView({ phase: "loading" });
    setAttempt(previous => ({ index: previous.index + 1, fresh }));
  }

  if (view.phase === "ready" && view.result.workspace) return renderWorkspace(view.result.workspace, view.result);

  return <main className="bg-lifeos-app min-h-dvh px-4 py-12 text-lifeos-text">
    <section className="lifeos-surface-panel mx-auto max-w-xl space-y-5 p-6 sm:p-8">
      <h1 className="text-3xl font-bold">Welcome to LifeOS</h1>
      {view.phase === "loading" && <p role="status">Opening your local workspace…</p>}
      {view.phase === "error" && <>
        <p role="alert">{view.message}</p>
        <Button onClick={() => load(false)}>Retry opening workspace</Button>
      </>}
      {view.phase === "ready" && <>
        <p>Use LifeOS on this device without an account or AI setup.</p>
        <div className="flex flex-wrap gap-3">
          <Button onClick={() => load(true)}>Start fresh</Button>
          {restore ?? <Button disabled variant="secondary">Restore a backup</Button>}
        </div>
      </>}
    </section>
  </main>;
}
