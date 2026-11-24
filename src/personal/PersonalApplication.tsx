import { lazy, Suspense, useRef, useState } from "react";
import type { ReactNode } from "react";
import AppShell from "../components/AppShell";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import CaptureFab from "../components/capture/CaptureFab";
import CaptureModal from "../components/capture/CaptureModal";
import DailyCommandCenter from "../dashboard/DailyCommandCenter";
import Planning from "../pages/Planning";
import Tasks from "../pages/Tasks";
import Habits from "../pages/Habits";
import { AtlasAIOrchestrator } from "../atlas/orchestration/AtlasAIOrchestrator";
import { useApp } from "../context/AppContext";
import { useDataServices } from "../data/DataServicesContext";
import { useTheme } from "../theme/themeContext";
import { useWorkspace } from "../workspace/workspaceContext";
import type { PersonalWorkspace } from "./personalRegistry";
import { PersonalMorningBrief } from "./PersonalMorningBrief";

const deterministicAtlas = new AtlasAIOrchestrator(null);
const Statistics = lazy(() => import("../pages/Statistics"));
const Reviews = lazy(() => import("../pages/Reviews"));
const LocalFocusApplication = lazy(() => import("../focus/LocalFocusApplication")
  .then(module => ({ default: module.LocalFocusApplication })));
const pages = new Set(["dashboard", "planning", "tasks", "habits", "statistics", "reviews", "settings", "atlas", "focus"]);
const loadingPage = <p role="status" className="p-4 text-lifeos-text-secondary">Opening page…</p>;

function LocalPreferences({ recovery }: { recovery?: ReactNode }) {
  const { profile } = useApp();
  const { preference, setPreference } = useTheme();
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
  return <div className="mx-auto max-w-3xl space-y-5">
    <h1 className="lifeos-page-title">Personal settings</h1>
    <Card>
      <h2 className="text-xl font-bold">Profile</h2>
      <form className="mt-4 space-y-4" onSubmit={event => { event.preventDefault(); void save(); }}>
        <label className="block">Name<input className="lifeos-input mt-1 block w-full" value={name} onChange={event => setName(event.target.value)} /></label>
        <label className="block">Occupation<input className="lifeos-input mt-1 block w-full" value={occupation} onChange={event => setOccupation(event.target.value)} /></label>
        <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save profile"}</Button>
      </form>
      {status && <p role={failure ? "alert" : "status"} className="mt-3">{status}</p>}
    </Card>
    <Card>
      <h2 className="text-xl font-bold">Appearance</h2>
      <div className="mt-3 flex flex-wrap gap-2">
        {(["light", "dark", "system"] as const).map(theme => <Button key={theme} variant="secondary"
          aria-pressed={theme === preference} onClick={() => setPreference(theme)} className="capitalize">{theme}</Button>)}
      </div>
    </Card>
    {recovery}
  </div>;
}

export function PersonalApplication({ workspace, recovery }: {
  workspace: PersonalWorkspace; recovery?: ReactNode;
}) {
  const [page, setPage] = useState("dashboard");
  const [open, setOpen] = useState(false);
  const [capture, setCapture] = useState(false);
  const [focusTask, setFocusTask] = useState<number>();
  const mainContentRef = useRef<HTMLElement>(null);
  const { addCapture } = useApp();
  function navigate(destination: string) {
    if (!pages.has(destination)) return;
    setPage(destination);
    setOpen(false);
    mainContentRef.current?.scrollTo({ top: 0 });
  }
  if (page === "focus") {
    return <Suspense fallback={loadingPage}>
      <LocalFocusApplication focus={workspace.focus} orchestrator={deterministicAtlas}
        initialTaskId={focusTask} onContinue={() => navigate("focus")}
        onExit={() => { setFocusTask(undefined); navigate("dashboard"); }} />
    </Suspense>;
  }
  return <AppShell personalNavigation currentPage={page} setCurrentPage={navigate}
    navigationOpen={open} setNavigationOpen={setOpen} mainContentRef={mainContentRef}
    floatingControls={<><CaptureFab onClick={() => setCapture(true)} /><CaptureModal
      open={capture} onClose={() => setCapture(false)} onCapture={addCapture} /></>}>
    {page === "dashboard" && <DailyCommandCenter orchestrator={deterministicAtlas}
      onNavigate={navigate} onOpenCapture={() => setCapture(true)}
      onStartFocus={id => { setFocusTask(id); navigate("focus"); }} />}
    {page === "planning" && <Planning onNavigate={navigate} />}
    {page === "tasks" && <Tasks />}
    {page === "habits" && <Habits />}
    <Suspense fallback={loadingPage}>
      {page === "statistics" && <Statistics />}
      {page === "reviews" && <Reviews local onCreateLifeGoal={() => navigate("planning")} />}
    </Suspense>
    {page === "settings" && <LocalPreferences recovery={recovery} />}
    {page === "atlas" && <PersonalMorningBrief orchestrator={deterministicAtlas} navigate={navigate} />}
  </AppShell>;
}
