import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode, RefCallback } from "react";
import AppShell from "../components/AppShell";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import { AtlasSignal } from "../components/atlas/AtlasSignal";
import CaptureFab from "../components/capture/CaptureFab";
import CaptureModal from "../components/capture/CaptureModal";
import DailyCommandCenter from "../dashboard/DailyCommandCenter";
import Planning from "../pages/Planning";
import Tasks from "../pages/Tasks";
import Habits from "../pages/Habits";
import { AtlasAIOrchestrator } from "../atlas/orchestration/AtlasAIOrchestrator";
import { useApp } from "../context/AppContext";
import { useDataServices } from "../data/DataServicesContext";
import { AppearanceStudio } from "./appearance/AppearanceStudio";
import { useWorkspace } from "../workspace/workspaceContext";
import type { PersonalWorkspace } from "./personalRegistry";
import { PersonalCommandPalette, type PersonalCommand } from "./PersonalCommandPalette";
import { EchoEntry, type FocusVoiceEvent } from "./voice/EchoEntry";

const deterministicAtlas = new AtlasAIOrchestrator(null);
const Statistics = lazy(() => import("../pages/Statistics"));
const Reviews = lazy(() => import("../pages/Reviews"));
const PersonalDashboard = lazy(() => import("./widgets/PersonalDashboard"));
const PersonalMorningBrief = lazy(() => import("./PersonalMorningBrief").then(module => ({ default: module.PersonalMorningBrief })));
const PrimeContextSummary = lazy(() => import("./atlas/PrimeContextSummary"));
const LocalFocusApplication = lazy(() => import("../focus/LocalFocusApplication")
  .then(module => ({ default: module.LocalFocusApplication })));
const pages = new Set(["dashboard", "planning", "tasks", "habits", "statistics", "reviews", "settings", "atlas", "focus"]);
const loadingPage = <p role="status" className="p-4 text-lifeos-text-secondary">Opening page…</p>;
const focusAppearance = () => document.getElementById("personal-appearance")?.focus();

function PrimeContext({ workspace, page, onOpen }: { workspace: PersonalWorkspace; page: "planning" | "tasks"; onOpen(): void }) {
  const [open, setOpen] = useState(false);
  return <details className="lifeos-surface-panel mx-auto mb-4 max-w-7xl p-4"
    onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer font-semibold"><AtlasSignal compact /> {page === "planning" ? "Check goal feasibility with ATLAS" : "Review what fits today with ATLAS"}</summary>
    {open && <Suspense fallback={loadingPage}><PrimeContextSummary workspace={workspace} page={page} onOpen={onOpen} /></Suspense>}
  </details>;
}

function LocalPreferences({ recovery, voiceStudio }: { recovery?: ReactNode; voiceStudio: RefCallback<HTMLDivElement> }) {
  const { profile } = useApp();
  const { profileRepository } = useDataServices();
  const scope = useWorkspace();
  const [name, setName] = useState(profile.name);
  const [occupation, setOccupation] = useState(profile.occupation);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [failure, setFailure] = useState(false);
  const pending = useRef(false);
  async function save() {
    if (pending.current || !scope.isCurrent()) return;
    pending.current = true;
    setSaving(true);
    setStatus(null);
    try {
      await profileRepository.replace({ ...profile, name: name.trim(), occupation: occupation.trim() });
      if (scope.isCurrent()) { setStatus("Profile saved on this device."); setFailure(false); }
    } catch {
      if (scope.isCurrent()) { setStatus("Profile could not be saved."); setFailure(true); }
    } finally {
      pending.current = false;
      if (scope.isCurrent()) setSaving(false);
    }
  }
  return <div data-personal-settings="" className="mx-auto max-w-3xl space-y-5">
    <header className="lifeos-page-header">
      <h1 className="lifeos-page-title">Personal settings</h1>
      <p className="lifeos-page-description">Your workspace lives in this browser. Keep a protected backup to recover it on another device.</p>
      <nav className="aurora-settings-links mt-4 flex flex-wrap gap-2" aria-label="Settings sections">
        <a href="#personal-profile">Profile</a><a href="#personal-appearance">Appearance</a>
        <a href="#personal-voice">{(import.meta.env?.PERSONAL_RELEASE_CHANNEL ?? "local") === "local" ? "ATLAS Voice" : "ATLAS Commands"}</a><a href="#personal-privacy">Privacy and accessibility</a>
        <a href="#personal-recovery">Backup and recovery</a><a href="#personal-installation">Installation and updates</a>
      </nav>
    </header>
    <Card>
      <h2 id="personal-profile" className="text-xl font-bold">Profile</h2>
      <form className="mt-4 space-y-4" onSubmit={event => { event.preventDefault(); void save(); }}>
        <label className="block">Name<input className="lifeos-field mt-1 block w-full" value={name} onChange={event => setName(event.target.value)} /></label>
        <label className="block">Occupation<input className="lifeos-field mt-1 block w-full" value={occupation} onChange={event => setOccupation(event.target.value)} /></label>
        <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save profile"}</Button>
      </form>
      {status && <p role={failure ? "alert" : "status"} className="mt-3">{status}</p>}
    </Card>
    <AppearanceStudio />
    <div ref={voiceStudio} />
    <Card>
      <h2 id="personal-privacy" className="text-xl font-bold">Privacy and accessibility</h2>
      <p className="mt-2 text-sm text-lifeos-text-secondary">Your workspace stays in this browser. Connected dashboard widgets ask before using their external sources.</p>
      <p className="mt-2 text-sm text-lifeos-text-secondary">Use Appearance to reduce motion, turn off the opening, or restore solid surfaces for readability.</p>
      <a className="mt-3 inline-block text-lifeos-accent underline" href="#personal-appearance">Open appearance controls</a>
    </Card>
    {recovery}
  </div>;
}

export function PersonalApplication({ workspace, recovery, suspendVoice }: {
  workspace: PersonalWorkspace; recovery?: ReactNode; suspendVoice?: boolean;
}) {
  const [page, setPage] = useState("dashboard");
  const [open, setOpen] = useState(false);
  const [capture, setCapture] = useState(false);
  const [commands, setCommands] = useState(false);
  const [focusTask, setFocusTask] = useState<number>();
  const [voiceStudio, setVoiceStudio] = useState<HTMLDivElement | null>(null);
  const [focusEvent, setFocusEvent] = useState<FocusVoiceEvent>();
  const mainContentRef = useRef<HTMLElement>(null);
  const { addCapture, profile } = useApp();
  const goAppearance = useRef(false);
  useLayoutEffect(() => {
    if (page !== "settings" || !goAppearance.current) return;
    goAppearance.current = false;
    focusAppearance();
  }, [page]);
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (page === "focus" || event.repeat || event.altKey || !(event.ctrlKey || event.metaKey) ||
        event.key.toLowerCase() !== "k" || document.querySelector("dialog[open]")) return;
      event.preventDefault();
      setCommands(true);
    }
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [page]);
  function navigate(destination: string) {
    if (!pages.has(destination)) return;
    setPage(destination);
    setOpen(false);
    mainContentRef.current?.scrollTo({ top: 0 });
  }
  function runCommand(command: PersonalCommand) {
    setCommands(false);
    if (command === "capture") { setOpen(false); setCapture(true); }
    else if (command === "appearance") {
      setOpen(false);
      if (page === "settings") requestAnimationFrame(focusAppearance);
      else { goAppearance.current = true; navigate("settings"); }
    } else navigate(command);
  }
  return <>
    {page === "focus" ? <div className="aurora-focus"><Suspense fallback={loadingPage}>
      <LocalFocusApplication focus={workspace.focus} orchestrator={deterministicAtlas}
        initialTaskId={focusTask} onContinue={() => navigate("focus")}
        onExit={() => { setFocusTask(undefined); navigate("dashboard"); }}
        onOpenTasks={() => { setFocusTask(undefined); navigate("tasks"); }}
        onSavedSession={kind => setFocusEvent({ kind })} />
    </Suspense></div> : <AppShell personalNavigation personalProfile={profile} onOpenCommands={() => setCommands(true)} currentPage={page} setCurrentPage={navigate}
    navigationOpen={open} setNavigationOpen={setOpen} mainContentRef={mainContentRef}
    floatingControls={<><CaptureFab onClick={() => setCapture(true)} /><CaptureModal
      open={capture} onClose={() => setCapture(false)} onCapture={addCapture} />
      {commands && <PersonalCommandPalette onClose={() => setCommands(false)} onCommand={runCommand} />}</>}>
    {page === "dashboard" && (() => {
      const openCapture = () => setCapture(true);
      const openFocus = (id?: number) => { setFocusTask(id); navigate("focus"); };
      const overview = <DailyCommandCenter personal orchestrator={deterministicAtlas}
        onNavigate={navigate} onOpenCapture={openCapture} onStartFocus={openFocus} />;
      return <Suspense fallback={overview}>
        <PersonalDashboard key={workspace.database.name} overview={overview} workspace={workspace}
          orchestrator={deterministicAtlas} navigation={{ navigate, openCapture, openFocus }} />
      </Suspense>;
    })()}
    {page === "planning" && <section data-personal-page="planning" aria-label="Planning workspace">
      <PrimeContext key={workspace.database.name + ":planning"} workspace={workspace} page="planning" onOpen={() => navigate("atlas")} />
      <Planning onNavigate={navigate} />
    </section>}
    {page === "tasks" && <section data-personal-page="tasks" aria-label="Task workspace">
      <PrimeContext key={workspace.database.name + ":tasks"} workspace={workspace} page="tasks" onOpen={() => navigate("atlas")} />
      <Tasks />
    </section>}
    {page === "habits" && <section data-personal-page="habits" aria-label="Habit workspace"><Habits /></section>}
    <Suspense fallback={loadingPage}>
      {page === "statistics" && <Statistics onEmptyTasks={() => navigate("tasks")} />}
      {page === "reviews" && <Reviews local onCreateLifeGoal={() => navigate("planning")} />}
    </Suspense>
    {page === "settings" && <LocalPreferences recovery={recovery} voiceStudio={setVoiceStudio} />}
    {page === "atlas" && <Suspense fallback={loadingPage}>
      <PersonalMorningBrief key={workspace.database.name} orchestrator={deterministicAtlas} navigate={navigate} workspace={workspace} />
    </Suspense>}
    </AppShell>}
    {!suspendVoice && <EchoEntry key={workspace.database.name} workspace={workspace} orchestrator={deterministicAtlas} page={page}
      studio={voiceStudio} focusEvent={focusEvent} navigate={navigate} />}
  </>;
}
