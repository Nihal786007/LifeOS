import { useEffect, useRef, useState } from "react";
import type { ComponentType } from "react";
import Button from "../components/ui/Button";
import type { PersonalRegistry, PersonalSelection, PersonalWorkspace, VerifiedCandidate } from "./personalRegistry";
import { LocalStorageError } from "../data/local/localStorageError";
import { PersonalRestore } from "./PersonalRestore";
import { PersonalOpening } from "./appearance/PersonalOpening";

interface Props {
  registry: PersonalRegistry;
  workspaceView: ComponentType<PersonalWorkspaceViewProps>;
}
export interface PersonalWorkspaceViewProps {
  registry: PersonalRegistry;
  workspace: PersonalWorkspace;
  selected: PersonalSelection;
  controls: PersonalSwitchControls;
  switching?: boolean;
}
export interface PersonalSwitchControls {
  activate(candidate: VerifiedCandidate): Promise<void>;
  previous(): Promise<void>;
}

type View = { phase: "loading" } | { phase: "error"; message: string } | { phase: "ready"; result: PersonalSelection };

export function PersonalStartup({ registry, workspaceView: WorkspaceView }: Props) {
  const [view, setView] = useState<View>({ phase: "loading" });
  const [attempt, setAttempt] = useState({ index: 0, fresh: false });
  const opened = useRef<PersonalWorkspace | null>(null);
  const switching = useRef(false);
  const [switchingUi, setSwitchingUi] = useState(false);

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

  useEffect(() => {
    if (view.phase !== "ready") return;
    let active = true;
    const checkSelection = () => {
      if (switching.current) return;
      void registry.read().then(current => {
        if (active && !switching.current && current.revision !== view.result.selection.revision) {
          setView({ phase: "loading" });
          setAttempt(previous => ({ index: previous.index + 1, fresh: false }));
        }
      }).catch(() => {
        if (active && !switching.current) {
          opened.current?.close();
          opened.current = null;
          setView({ phase: "error", message: "The saved workspace selection could not be checked." });
        }
      });
    };
    const stop = registry.watch(checkSelection);
    window.addEventListener("focus", checkSelection);
    document.addEventListener("visibilitychange", checkSelection);
    checkSelection();
    return () => {
      active = false;
      stop();
      window.removeEventListener("focus", checkSelection);
      document.removeEventListener("visibilitychange", checkSelection);
    };
  }, [registry, view, switchingUi]);

  async function switchWorkspace(action: (drain: () => Promise<void>) => Promise<unknown>) {
    if (switching.current || view.phase !== "ready") throw new LocalStorageError("revision-conflict");
    switching.current = true;
    setSwitchingUi(true);
    try {
      const bundle = view.result.workspace;
      await action(async () => { await bundle?.settle(); });
      load(false);
    } finally {
      switching.current = false;
      setSwitchingUi(false);
    }
  }
  const controls: PersonalSwitchControls = {
    activate: candidate => switchWorkspace(drain => registry.activate(candidate, drain)),
    previous: () => switchWorkspace(drain => {
      if (view.phase !== "ready") throw new LocalStorageError("revision-conflict");
      return registry.usePrevious(view.result.selection, drain);
    }),
  };

  const opening = <PersonalOpening ready={view.phase === "ready" && !switchingUi}
    workspace={view.phase === "ready" ? view.result.workspace : null} />;
  if (view.phase === "ready" && view.result.workspace) return <>
    {opening}
    {switchingUi && <p role="status" className="px-4 py-2">Switching workspace…</p>}
    <div inert={switchingUi}><WorkspaceView registry={registry} workspace={view.result.workspace} selected={view.result} controls={controls}
      switching={switchingUi} /></div>
  </>;

  return <>{opening}<main data-personal-startup="" className="bg-lifeos-app min-h-dvh px-4 py-12 text-lifeos-text">
    <section className="lifeos-surface-panel mx-auto max-w-xl space-y-5 p-6 sm:p-8">
      <h1 className="text-3xl font-bold">Welcome to LifeOS</h1>
      {view.phase === "loading" && <p role="status">Opening your local workspace…</p>}
      {view.phase === "error" && <>
        <p role="alert">{view.message}</p>
        <Button onClick={() => load(false)}>Retry opening workspace</Button>
      </>}
      {view.phase === "ready" && <>
        <p>Keep your goals, tasks and habits together. Your workspace saves in this browser.</p>
        <div className="flex flex-wrap gap-3">
          <Button onClick={() => load(true)}>Start fresh</Button>
        </div>
        {switchingUi && <p role="status">Switching workspace…</p>}
        <div inert={switchingUi}><PersonalRestore key={view.result.selection.revision} registry={registry} selection={view.result.selection} controls={controls} /></div>
      </>}
    </section>
  </main></>;
}
