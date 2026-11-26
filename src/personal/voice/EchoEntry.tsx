import { lazy, Suspense, useEffect, useState } from "react";
import { AtlasSignal } from "../../components/atlas/AtlasSignal";
import type { PersonalWorkspace } from "../personalRegistry";
import type { AtlasAIOrchestrator } from "../../atlas/orchestration/AtlasAIOrchestrator";
import { echoPreferencesKey, readDeviceEchoPreferences } from "./echoPreferences";

const Hub = lazy(() => import("./EchoHub"));
const audioPilot = (import.meta.env?.PERSONAL_RELEASE_CHANNEL ?? "local") === "local";
export type FocusVoiceEvent = { kind: "started" | "completed" };

export function EchoEntry({ workspace, orchestrator, page, studio, focusEvent, navigate }: {
  workspace: PersonalWorkspace;
  orchestrator: Pick<AtlasAIOrchestrator, "buildDeterministicPackage">;
  page: string;
  studio: HTMLDivElement | null;
  focusEvent?: FocusVoiceEvent;
  navigate(page: string): void;
}) {
  const [open, setOpen] = useState(false);
  const [automatic, setAutomatic] = useState(false);
  const [visited, setVisited] = useState(false);
  useEffect(() => {
    if (!audioPilot) return;
    const read = () => {
      const settings = readDeviceEchoPreferences();
      setAutomatic(settings.enabled && (settings.morning || settings.evening || settings.focus) && !settings.privacy);
    };
    const timer = window.setTimeout(read, 900);
    const changed = (event: StorageEvent) => {
      if (event.key === echoPreferencesKey || event.key === null) read();
    };
    window.addEventListener("storage", changed);
    return () => { window.clearTimeout(timer); window.removeEventListener("storage", changed); };
  }, []);
  return <>
    <button type="button" className="echo-entry lifeos-icon-button"
      aria-label={audioPilot ? "Open ATLAS Voice" : "Open ATLAS Commands"} title={audioPilot ? "ATLAS Voice" : "ATLAS Commands"}
      onClick={() => { setVisited(true); setOpen(true); }}>
      <AtlasSignal compact />
    </button>
    {(visited || studio || automatic) && <Suspense fallback={open ? <p className="echo-status" role="status">Opening ATLAS…</p> : null}>
      <Hub workspace={workspace} orchestrator={orchestrator} page={page} studio={studio} open={open} audioPilot={audioPilot}
        focusEvent={focusEvent} navigate={navigate} close={() => setOpen(false)} retain={() => setVisited(true)} />
    </Suspense>}
  </>;
}
