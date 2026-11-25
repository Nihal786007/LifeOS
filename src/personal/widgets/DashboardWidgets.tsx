import { Suspense, useEffect, useMemo, useState } from "react";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import { AtlasSignal } from "../../components/atlas/AtlasSignal";
import type { AtlasAIOrchestrator } from "../../atlas/orchestration/AtlasAIOrchestrator";
import { useAtlasCanonicalState } from "../../atlas/state/useAtlasCanonicalState";
import { buildDailyCommandCenter } from "../../dashboard/dailyCommandCenterModel";
import type { PersonalWorkspace } from "../personalRegistry";
import type { WidgetInstance } from "./widgetLayout";
import { widgetRegistry, type WidgetNavigation } from "./widgetRegistry";

export default function DashboardWidgets({ widgets, workspace, orchestrator, navigation }: {
  widgets: WidgetInstance[]; workspace: PersonalWorkspace; orchestrator: AtlasAIOrchestrator; navigation: WidgetNavigation;
}) {
  const state = useAtlasCanonicalState();
  const [clock, setClock] = useState(Date.now);
  useEffect(() => {
    const refresh = () => setClock(Date.now());
    const timer = window.setInterval(refresh, 15_000);
    document.addEventListener("visibilitychange", refresh);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, []);
  const pack = useMemo(() => orchestrator.buildDeterministicPackage(state), [orchestrator, state]);
  const now = new Date(clock);
  const daily = useMemo(() => buildDailyCommandCenter({ ...state, capturedAt: new Date(clock).toISOString() },
    pack.intelligenceReport.priorities.rankedTasks), [state, pack, clock]);
  const recommendation = pack.dailyBrief.primaryFocus.kind !== "maintenance" ? pack.dailyBrief.primaryFocus.title : undefined;
  const visible = widgets.filter(widget => !widget.hidden);
  if (visible.length === 0) return <p className="lifeos-empty-state">Your dashboard has no visible widgets. Use Edit dashboard to add or show one.</p>;
  return <div className="nexus-grid" aria-label="Your dashboard widgets">
    {visible.map(widget => {
      const entry = widgetRegistry[widget.type];
      const View = entry.render;
      return <section data-widget={widget.type} data-widget-size={widget.size} key={widget.id} className="min-w-0"
        aria-labelledby={`widget-${widget.id}`}>
        <Card className="h-full">
          <div className="signature-widget-header mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-lg font-bold" id={`widget-${widget.id}`}>
              {widget.type === "atlas" && <AtlasSignal compact state={recommendation ? "available" : "ready"} />}{entry.name}
            </h2>
            {entry.destination && <Button variant="ghost" onClick={() => navigation.navigate(entry.destination!)}>Open {entry.name}</Button>}
          </div>
          <Suspense fallback={<p role="status" className="text-sm text-lifeos-text-secondary">Opening widget…</p>}>
            <View widget={widget} state={state} now={now} daily={daily} workspace={workspace}
              recommendation={recommendation} navigation={navigation} />
          </Suspense>
        </Card>
      </section>;
    })}
  </div>;
}
