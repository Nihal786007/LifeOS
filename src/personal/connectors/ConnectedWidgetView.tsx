import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Button from "../../components/ui/Button";
import { useWorkspace } from "../../workspace/workspaceContext";
import type { WidgetNavigation, WidgetViewProps } from "../widgets/WidgetViews";
import type { LocalWorkspaceDatabase } from "../../data/local/localWorkspaceDatabase";
import { connectorRequest, isConnected, widgetSourceKey, type ConnectedWidget } from "../widgets/widgetLayout";
import { connectorCache, type ConnectorSnapshot } from "./cache";
import { feeds, policies, weatherSource } from "./contracts";

const conditions = (code: number) => {
  if (code === 0) return "Clear";
  if (code === 1) return "Mainly clear";
  if (code === 2) return "Partly cloudy";
  if (code === 3) return "Overcast";
  if (code <= 48) return "Fog";
  if (code <= 57) return "Drizzle";
  if (code <= 67) return "Rain";
  if (code <= 77 || code === 85 || code === 86) return "Snow";
  if (code <= 82) return "Rain showers";
  return "Thunderstorms";
};
const dateTime = (value: number | string) => new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" })
  .format(new Date(value));

export default function ConnectedWidgetView({ widget, workspace, now, navigation }: WidgetViewProps) {
  if ((import.meta.env?.PERSONAL_RELEASE_CHANNEL ?? "local") !== "local") {
    return isConnected(widget) ? <p className="text-sm text-lifeos-text-secondary">External information sources are paused for this release channel.</p> : null;
  }
  return isConnected(widget) ? <Connection key={widgetSourceKey(widget)} source={widget} database={workspace.database}
    now={now} setConnection={navigation.setConnection} /> : null;
}

function Connection({ database, source, now, setConnection }: {
  source: ConnectedWidget; database: LocalWorkspaceDatabase; now: Date; setConnection: WidgetNavigation["setConnection"];
}) {
  const scope = useWorkspace();
  const cache = useMemo(() => connectorCache(database, scope, source), [database, scope, source]);
  const [current, setCurrent] = useState<ConnectorSnapshot>();
  const [online, setOnline] = useState(navigator.onLine);
  const [visible, setVisible] = useState(() => document.visibilityState === "visible");
  const [pending, setPending] = useState(false);
  const [control, setControl] = useState(false);
  const [error, setError] = useState("");
  const operation = useRef<AbortController>(null);
  const controls = useRef(false);
  const enabled = source.config.enabled;
  const interval = policies[source.config.interval];
  const sourceName = source.type === "weather" ? weatherSource.name : feeds[source.config.feed].name;
  const sourceHref = source.type === "weather" ? weatherSource.attribution : feeds[source.config.feed].url;
  const snapshot = current?.key === widgetSourceKey(source) ? current : undefined;

  useEffect(() => {
    const update = () => { setOnline(navigator.onLine); setVisible(document.visibilityState === "visible"); };
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  useEffect(() => {
    let live = true;
    let ticket = 0;
    const read = () => {
      const request = ++ticket;
      void cache.read().then(value => {
        if (live && request === ticket) setCurrent(value);
      }, () => { if (live && request === ticket) setError("Saved public information could not be read."); });
    };
    const stop = cache.watch(read);
    read();
    return () => { live = false; stop(); };
  }, [cache]);
  useEffect(() => {
    if (!enabled || !online || !visible) operation.current?.abort();
    return () => operation.current?.abort();
  }, [cache, enabled, online, visible]);

  const refresh = useCallback(async (manual: boolean) => {
    if (operation.current || controls.current || !enabled || !navigator.onLine ||
        document.visibilityState !== "visible" || !scope.isCurrent()) return;
    const controller = new AbortController();
    operation.current = controller;
    setPending(true); setError("");
    try {
      const id = await cache.reserve(Date.now(), manual);
      if (id && !controller.signal.aborted && scope.isCurrent()) {
        const { requestPublicInformation } = await import("./transport");
        if (controller.signal.aborted || !scope.isCurrent()) return;
        const response = await requestPublicInformation(scope.key, connectorRequest(source), controller.signal);
        if (!controller.signal.aborted && scope.isCurrent()) await cache.finish(id, response, Date.now());
      }
    } catch {
      if (!controller.signal.aborted && scope.isCurrent()) setError("The refresh could not be saved.");
    } finally {
      operation.current = null;
      if (scope.isCurrent()) setPending(false);
    }
  }, [scope, source, enabled, cache]);

  useEffect(() => {
    if (enabled && online && visible && interval && snapshot &&
        now.getTime() >= Math.max(snapshot.nextAllowed, snapshot.retrievedAt + interval)) {
      const timer = window.setTimeout(() => void refresh(false), 0);
      return () => window.clearTimeout(timer);
    }
  }, [enabled, online, visible, interval, snapshot, now, refresh]);

  async function change(clear: boolean) {
    if (controls.current) return;
    controls.current = true; setControl(true); setError("");
    operation.current?.abort();
    try {
      if (clear) {
        if (!await cache.clear()) throw Error("The source changed");
      } else await setConnection(source.id, !enabled);
    } catch {
      if (scope.isCurrent()) setError("The change could not be saved. Review the current layout and try again.");
    } finally { controls.current = false; if (scope.isCurrent()) setControl(false); }
  }

  const readyAt = snapshot?.nextAllowed ?? 0;
  const coolingDown = readyAt > now.getTime();
  const information = snapshot?.information;
  const stale = !!snapshot?.retrievedAt && now.getTime() - snapshot.retrievedAt >= (interval || policies.daily);
  const status = !enabled ? "Disconnected" : !online ? "Offline" : pending ? "Refreshing…" : stale ? "Stale" : information ? "Connected" : "Ready to refresh";
  return <div className="space-y-3 break-words">
    <p className="text-sm text-lifeos-text-secondary" aria-live="polite">
      {source.type === "weather" ? source.config.city : source.config.category || sourceName}
      {" · "}{status}
    </p>
    {information?.type === "weather" && <>
      <p className="text-3xl font-semibold tabular-nums">{Math.round(information.current.temperature)}°C</p>
      <p className="text-sm">{conditions(information.current.code)}</p>
      <ul className="space-y-1 text-sm text-lifeos-text-secondary">{information.daily.map(day => <li key={day.day}>
        {day.day} · {Math.round(day.low)}°–{Math.round(day.high)}° · {conditions(day.code)}
      </li>)}</ul>
    </>}
    {information?.type === "news" && <ul className="space-y-3">{information.articles.map(article => <li key={article.url}>
      <a className="inline-flex min-h-11 items-center text-sm font-semibold text-lifeos-accent underline" href={article.url}
        target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">{article.title}</a>
      {article.published && <time className="block text-xs text-lifeos-text-secondary" dateTime={article.published}>{dateTime(article.published)}</time>}
      {article.summary && <p className="text-xs text-lifeos-text-secondary">{article.summary}</p>}
    </li>)}</ul>}
    {information && <p className="text-xs text-lifeos-text-secondary">
      {(!enabled || !online || stale || !!snapshot.failure) && "Cached · "}Last successful update {dateTime(snapshot.retrievedAt)}
    </p>}
    <p className="text-xs text-lifeos-text-secondary">
      <a href={sourceHref} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className="underline">{sourceName}</a>
      {source.type === "weather" && <> · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer" className="underline">CC BY 4.0</a> · rounded temperatures · personal/non-commercial use</>}
    </p>
    {snapshot?.failure && <p role="status" className="text-sm text-lifeos-text-secondary">
      {snapshot.failure === "limited" ? "Source rate limited this connection." : snapshot.failure === "invalid" ? "Source returned unsupported information."
        : snapshot.failure === "timeout" ? "Source did not respond in time." : "Source is unavailable or blocks direct browser access."}
      {coolingDown && " Retry after " + dateTime(readyAt) + "."}
    </p>}
    {error && <p role="alert" className="text-sm text-lifeos-danger">{error}</p>}
    <div className="flex flex-wrap gap-2">
      <Button variant="secondary" disabled={control} onClick={() => void change(false)}>{enabled ? "Disconnect" : "Enable connection"}</Button>
      <Button variant="secondary" disabled={control || pending || !enabled || !online || !snapshot || coolingDown}
        onClick={() => void refresh(true)}>Refresh now</Button>
      {information && <Button variant="ghost" disabled={control} onClick={() => void change(true)}>Clear cached information</Button>}
    </div>
  </div>;
}
