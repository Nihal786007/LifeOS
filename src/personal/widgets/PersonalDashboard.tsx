import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Button from "../../components/ui/Button";
import { useWorkspace } from "../../workspace/workspaceContext";
import type { AtlasAIOrchestrator } from "../../atlas/orchestration/AtlasAIOrchestrator";
import type { PersonalWorkspace } from "../personalRegistry";
import { dashboardRepository } from "./dashboardRepository";
import { isConnected, newWidget, validWidgets, withConnection, type DashboardRow, type WidgetInstance, type WidgetType } from "./widgetLayout";
import type { WidgetNavigation } from "./widgetRegistry";

const Editor = lazy(() => import("./DashboardEditor"));
const Widgets = lazy(() => import("./DashboardWidgets"));
const defaults: WidgetType[] = ["tasks", "habits", "goals", "focus", "atlas", "progress", "capture"];
const defaultWidgets = () => defaults.map(newWidget);
const loading = <p role="status" className="text-sm text-lifeos-text-secondary">Opening dashboard tools…</p>;

export default function PersonalDashboard({ overview, workspace, orchestrator, navigation }: {
  overview: ReactNode; workspace: PersonalWorkspace; orchestrator: AtlasAIOrchestrator;
  navigation: Omit<WidgetNavigation, "openInbox" | "setConnection">;
}) {
  const scope = useWorkspace();
  const repo = useMemo(() => dashboardRepository(workspace.database, scope), [workspace, scope]);
  const [saved, setSaved] = useState<DashboardRow>();
  const [draft, setDraft] = useState<{ widgets: WidgetInstance[]; revision: number; reset: boolean }>();
  const [readError, setReadError] = useState(false);
  const [message, setMessage] = useState("");
  const [showOverview, setShowOverview] = useState(false);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const inbox = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const editing = draft !== undefined;

  useEffect(() => {
    let live = true;
    let ticket = 0;
    const refresh = () => {
      const request = ++ticket;
      void repo.read().then(row => {
        if (!live || request !== ticket) return;
        setSaved(previous => !previous || row.revision >= previous.revision ? row : previous);
        setReadError(false);
      }, () => { if (live && request === ticket) setReadError(true); });
    };
    const stop = repo.subscribe(refresh);
    window.addEventListener("focus", refresh);
    refresh();
    return () => { live = false; stop(); window.removeEventListener("focus", refresh); };
  }, [repo]);

  useEffect(() => {
    if (editing) heading.current?.focus();
  }, [editing]);
  useEffect(() => {
    if (!showOverview || !inbox.current) return;
    inbox.current = false;
    const target = document.getElementById("capture-inbox-heading");
    target?.scrollIntoView({ block: "start" });
  }, [showOverview]);

  function edit() {
    if (!saved || readError) return;
    setMessage("");
    setDraft({ widgets: saved.widgets ?? defaultWidgets(), revision: saved.revision, reset: false });
  }

  function close() {
    setDraft(undefined);
    requestAnimationFrame(() => document.getElementById("nexus-edit-dashboard")?.focus());
  }

  async function save() {
    if (!draft || pending.current || !scope.isCurrent()) return;
    if (!draft.reset && !validWidgets(draft.widgets)) {
      setMessage("Complete each widget’s settings before saving. Check dates, website addresses and image sizes.");
      return;
    }
    pending.current = true; setBusy(true); setMessage("");
    try {
      const row = await repo.save(draft.revision, draft.reset ? null : draft.widgets);
      if (scope.isCurrent()) {
        setSaved(previous => !previous || row.revision >= previous.revision ? row : previous);
        setShowOverview(false);
        close();
      }
    } catch {
      if (scope.isCurrent()) setMessage("Layout was not saved. It may have changed in another window. Cancel to review the latest saved version before retrying.");
    } finally {
      pending.current = false;
      if (scope.isCurrent()) setBusy(false);
    }
  }

  const view = saved?.widgets && !showOverview && !readError;
  const showInbox = () => { inbox.current = true; setShowOverview(true); };
  async function setConnection(id: string, enabled: boolean) {
    if (!saved?.widgets) throw Error("No saved widget layout");
    const widgets = saved.widgets.map(widget => widget.id === id && isConnected(widget)
      ? withConnection(widget, enabled) : widget);
    const row = await repo.save(saved.revision, widgets);
    if (scope.isCurrent()) setSaved(previous => !previous || row.revision >= previous.revision ? row : previous);
  }
  return <>
    {draft && <header className="lifeos-page-header mb-4">
      <h1 className="lifeos-page-title" tabIndex={-1} ref={heading}>Edit dashboard</h1>
      <p className="lifeos-page-description">Arrange your widgets. These changes only affect this workspace’s dashboard.</p>
    </header>}
    {!draft && <div className="mb-4 flex flex-wrap items-center justify-end gap-2">
      {view && <h1 className="mr-auto text-2xl font-bold tracking-tight">Dashboard</h1>}
      {saved?.widgets && !readError && <Button variant="secondary" onClick={() => setShowOverview(open => !open)}>
        {showOverview ? "My widgets" : "Today overview"}
      </Button>}
      <Button id="nexus-edit-dashboard" variant="secondary" onClick={edit} disabled={!saved || readError}>Edit dashboard</Button>
    </div>}
    {readError && <p role="alert" className="mb-4 text-sm text-lifeos-danger">The saved layout could not be read. Your Today overview is available.</p>}
    {message && draft && <p role="alert" className="mb-3 text-sm text-lifeos-danger">{message}</p>}
    <Suspense fallback={loading}>
      {draft ? <Editor widgets={draft.widgets} update={widgets => setDraft({ ...draft, widgets, reset: false })} close={close}
        reset={() => { setMessage(""); setDraft({ ...draft, widgets: defaultWidgets(), reset: true }); }}
        save={() => void save()} busy={busy} />
        : view ? <Widgets widgets={saved.widgets!} workspace={workspace} orchestrator={orchestrator}
          navigation={{ ...navigation, openInbox: showInbox, setConnection }} />
          : overview}
    </Suspense>
  </>;
}
