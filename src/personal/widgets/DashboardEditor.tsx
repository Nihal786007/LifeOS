import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import Modal from "../../components/ui/Modal";
import { useApp } from "../../context/AppContext";
import { optimizeWallpaper } from "../appearance/wallpaperImage";
import { photoFormats } from "../appearance/appearancePreferences";
import {
  classifyWidgetImport, newWidget, PHOTO_IMAGE_LIMIT, safeWidgetUrl, WIDGET_LIMIT, widgetTypes, type WidgetImage, type WidgetInstance, type WidgetType,
} from "./widgetLayout";
import { cities, feedFromUrl, feeds, validFeedId, type RefreshInterval } from "../connectors/contracts";
import { widgetRegistry } from "./widgetRegistry";

async function prepareWidgetImage(file: File): Promise<WidgetImage> {
  const photo = await optimizeWallpaper(file);
  if (photo.size > PHOTO_IMAGE_LIMIT || (photo.type !== "image/webp" && photo.type !== "image/jpeg")) throw new Error("image-too-large");
  const bytes = new Uint8Array(await photo.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 32_768) binary += String.fromCharCode(...bytes.subarray(i, i + 32_768));
  return { mime: photo.type, base64: btoa(binary) };
}

function PictureChoice({ image, change, pending }: { image?: WidgetImage; change(image?: WidgetImage): void; pending(value: boolean): void }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  async function select(file?: File) {
    if (!file || loading) return;
    pending(true); setLoading(true); setError(false);
    try { change(await prepareWidgetImage(file)); }
    catch { setError(true); }
    finally { pending(false); setLoading(false); }
  }
  return <div className="space-y-2">
    <label className="block text-sm">Widget image
      <input className="lifeos-field mt-1 block w-full max-w-full" disabled={loading} type="file" accept={photoFormats}
        onChange={event => { const file = event.target.files?.[0]; event.currentTarget.value = ""; void select(file); }} />
    </label>
    {loading && <p role="status" className="text-sm">Preparing image…</p>}
    {error && <p role="alert" className="text-sm text-lifeos-danger">Choose a supported image that compresses to 512 KiB or less.</p>}
    {image && <>
      <img className="max-h-36 max-w-full rounded-lg object-contain" src={`data:${image.mime};base64,${image.base64}`} alt="Widget preview" />
      <Button variant="secondary" onClick={() => change(undefined)}>Remove image</Button>
    </>}
  </div>;
}

function Field({ label, value, change, maxLength, type = "text" }: {
  label: string; value: string; change(value: string): void; maxLength?: number; type?: string;
}) {
  return <label className="block min-w-0 text-sm">{label}
    <input className="lifeos-field mt-1 block w-full" aria-label={label} type={type} value={value} maxLength={maxLength}
      onChange={event => change(event.target.value)} />
  </label>;
}

function Settings({ widget, update, pending }: { widget: WidgetInstance; update(widget: WidgetInstance): void; pending(value: boolean): void }): ReactNode {
  if (widget.type === "weather" || widget.type === "news") {
    const interval = <label className="block text-sm">Refresh preference
      <select className="lifeos-field mt-1 block w-full" value={widget.config.interval}
        onChange={event => update({ ...widget, config: { ...widget.config, interval: event.target.value as RefreshInterval } } as WidgetInstance)}>
        <option value="manual">Manual only</option><option value="hourly">Hourly while dashboard is open</option>
        <option value="daily">Daily while dashboard is open</option>
      </select>
    </label>;
    if (widget.type === "news") return <>
      <label className="block text-sm">RSS source
        <select className="lifeos-field mt-1 block w-full" value={widget.config.feed} onChange={event => {
          const feed = event.target.value;
          if (validFeedId(feed)) update({ ...widget, config: { ...widget.config, feed, enabled: feed === widget.config.feed && widget.config.enabled } });
        }}>
          {Object.entries(feeds).map(([id, source]) => <option key={id} value={id}>{source.name}</option>)}
        </select>
      </label>
      <Field label="Personal category" maxLength={50} value={widget.config.category}
        change={category => update({ ...widget, config: { ...widget.config, category } })} />
      {interval}
      <p className="text-sm text-lifeos-text-secondary">Enable this source from its widget once your layout is saved.</p>
    </>;
    const city = cities.find(item => item[0] === widget.config.city && item[1] === widget.config.latitude && item[2] === widget.config.longitude);
    const coordinates = (field: "latitude" | "longitude" | "city", value: string) => update({
      ...widget, config: { ...widget.config, [field]: value, enabled: field === "city" && widget.config.enabled },
    });
    return <>
      <label className="block text-sm">Weather city
        <select className="lifeos-field mt-1 block w-full" value={city?.[0] ?? ""} onChange={event => {
          const next = cities.find(item => item[0] === event.target.value);
          if (next) update({ ...widget, config: { ...widget.config, city: next[0], latitude: next[1], longitude: next[2], enabled: false } });
        }}>
          <option value="">Choose a city or enter coordinates below</option>
          {cities.map(([name]) => <option key={name}>{name}</option>)}
        </select>
      </label>
      <Field label="Location label" maxLength={80} value={widget.config.city} change={value => coordinates("city", value)} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Latitude" maxLength={7} value={widget.config.latitude} change={value => coordinates("latitude", value)} />
        <Field label="Longitude" maxLength={7} value={widget.config.longitude} change={value => coordinates("longitude", value)} />
      </div>
      {interval}
      <p className="text-sm text-lifeos-text-secondary">Enter coordinates to two decimal places. When enabled, only these coordinates go to Open-Meteo. Its free API is for personal, non-commercial use.</p>
    </>;
  }
  if (widget.type === "note") return <label className="block text-sm">Note
    <textarea className="lifeos-field mt-1 block w-full" aria-label="Note" rows={4} maxLength={1600} value={widget.config.text}
      onChange={event => update({ ...widget, config: { text: event.target.value } })} />
  </label>;
  if (widget.type === "bookmark") {
    const set = (field: "title" | "url" | "description", value: string) =>
      update({ ...widget, config: { ...widget.config, [field]: value, ...(field === "url" && { reviewedAt: undefined }) } });
    return <>
      <Field label="Bookmark title" value={widget.config.title} change={value => set("title", value)} maxLength={100} />
      <Field label="Website address" type="url" value={widget.config.url} change={value => set("url", value)} maxLength={2048} />
      <Field label="Description" value={widget.config.description} change={value => set("description", value)} maxLength={320} />
      <Button variant="secondary" disabled={!safeWidgetUrl(widget.config.url)} onClick={() => update({
        ...widget, config: { ...widget.config, reviewedAt: new Intl.DateTimeFormat("sv-SE").format(new Date()) },
      })}>Mark source reviewed</Button>
      {widget.config.reviewedAt && <p className="text-xs">Reviewed by you on {widget.config.reviewedAt}</p>}
    </>;
  }
  if (widget.type === "countdown") {
    const set = (field: "title" | "date" | "time" | "zone" | "url", value: string) =>
      update({ ...widget, config: { ...widget.config, [field]: value, reviewedAt: undefined } });
    return <>
      <Field label="Event title" value={widget.config.title} change={value => set("title", value)} maxLength={100} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Target date" type="date" value={widget.config.date} change={value => set("date", value)} />
        <Field label="Target time (optional)" type="time" value={widget.config.time} change={value => set("time", value)} />
      </div>
      <Field label="Time zone" value={widget.config.zone} change={value => set("zone", value)} maxLength={64} />
      <Field label="Source website (optional)" type="url" value={widget.config.url} change={value => set("url", value)} maxLength={2048} />
      <PictureChoice image={widget.config.image} pending={pending} change={image => update({ ...widget, config: { ...widget.config, image } })} />
      <p className="text-sm text-lifeos-text-secondary">Check the date and time zone before saving. The countdown uses the date you confirm here.</p>
      <Button variant="secondary" disabled={!widget.config.date} onClick={() => update({
        ...widget, config: { ...widget.config, reviewedAt: new Intl.DateTimeFormat("sv-SE").format(new Date()) },
      })}>Mark date reviewed</Button>
      {widget.config.reviewedAt && <p className="text-xs">Reviewed by you on {widget.config.reviewedAt}</p>}
    </>;
  }
  if (widget.type === "photo") return <>
    <Field label="Caption" value={widget.config.caption} change={caption => update({ ...widget, config: { ...widget.config, caption } })} maxLength={120} />
    <PictureChoice image={widget.config.image} pending={pending} change={image => update({ ...widget, config: { ...widget.config, image } })} />
  </>;
  if (widget.type === "world-clock") return <>
    <Field label="City label" value={widget.config.label} change={label => update({ ...widget, config: { ...widget.config, label } })} maxLength={80} />
    <Field label="Time zone" value={widget.config.zone} change={zone => update({ ...widget, config: { ...widget.config, zone } })} maxLength={64} />
    <p className="text-sm text-lifeos-text-secondary">Use a name such as Asia/Kolkata or America/New_York.</p>
  </>;
}

function WidgetLibrary({ close, add, capacity }: { close(): void; add(widget: WidgetInstance): void; capacity: boolean }) {
  const { addCapture } = useApp();
  const [text, setText] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [photo, setPhoto] = useState<WidgetImage>();
  const [failure, setFailure] = useState("");
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const intakeId = useId();
  const suggestion = classifyWidgetImport(text);
  const feed = feedFromUrl(text);
  const choose = (type: WidgetType) => add(newWidget(type));

  async function readFile(file?: File) {
    if (!file || working.current) return;
    working.current = true;
    setBusy(true); setFailure("");
    try { setPhoto(await prepareWidgetImage(file)); setText(""); setConfirmed(true); }
    catch { setFailure("Choose a supported image that compresses to 512 KiB or less."); }
    finally { working.current = false; setBusy(false); }
  }

  async function saveCapture() {
    if (!text.trim() || working.current) return;
    working.current = true;
    setBusy(true); setFailure(""); setSaved("");
    try { await addCapture(text.trim()); setSaved("Saved to Capture inbox."); }
    catch { setFailure("Capture save could not be confirmed. Review your inbox."); }
    finally { working.current = false; setBusy(false); }
  }

  function reviewImport(type = photo ? "photo" : feed ? "news" : suggestion.type) {
    if (type === "photo" && photo) {
      const item = newWidget("photo");
      if (item.type === "photo") add({ ...item, config: { ...item.config, image: photo } });
    } else if (type === "news" && feed) {
      const item = newWidget("news");
      if (item.type === "news") add({ ...item, config: { ...item.config, feed } });
    } else if (type === "countdown") {
      const item = newWidget("countdown");
      if (item.type === "countdown") add({ ...item, config: { ...item.config, date: suggestion.type === "countdown" ? suggestion.date : "" } });
    } else if (type === "bookmark" && suggestion.type === "bookmark") {
      const item = newWidget("bookmark");
      if (item.type === "bookmark") add({ ...item, config: { ...item.config, url: suggestion.url } });
    } else {
      const item = newWidget("note");
      if (item.type === "note") add({ ...item, config: { text: text.trim() } });
    }
  }

  return <Modal open title="Widget Library" description="Choose a widget or preview something you bring into LifeOS."
    onClose={() => { if (!busy) close(); }} footer={<Button variant="secondary" disabled={busy} onClick={close}>Close library</Button>}>
    <section className="space-y-3 rounded-xl border border-dashed border-lifeos-border p-3" aria-label="Import to dashboard"
      onDragOver={event => event.preventDefault()} onDrop={event => {
        event.preventDefault();
        if (working.current) return;
        const file = event.dataTransfer.files[0];
        if (file) { void readFile(file); return; }
        const dropped = event.dataTransfer.getData("text/plain") || event.dataTransfer.getData("text/uri-list").split(/\r?\n/).find(line => !line.startsWith("#")) || "";
        setPhoto(undefined); setText(dropped.slice(0, 1600)); setConfirmed(false); setSaved(""); setFailure("");
      }}>
      <label className="block text-sm font-semibold" htmlFor={intakeId}>Drop or paste text or a link</label>
      <textarea id={intakeId} rows={3} className="lifeos-field block w-full" maxLength={1600} value={text} disabled={busy}
        onChange={event => { setText(event.target.value); setPhoto(undefined); setConfirmed(false); setSaved(""); }} />
      <label className="block text-sm">Or choose a local image
        <input type="file" className="lifeos-field mt-1 block w-full max-w-full" accept={photoFormats} disabled={busy}
          onChange={event => void readFile(event.target.files?.[0])} />
      </label>
      {busy && <p role="status" className="text-sm">Working…</p>}
      {failure && <p role="alert" className="text-sm text-lifeos-danger">{failure}</p>}
      {!confirmed && <Button variant="secondary" disabled={busy || !text.trim()} onClick={() => setConfirmed(true)}>Preview import</Button>}
      {confirmed && <div className="space-y-2 rounded-lg bg-lifeos-surface-secondary p-3">
        {photo ? <img className="max-h-32 max-w-full rounded-lg" src={`data:${photo.mime};base64,${photo.base64}`} alt="Imported image preview" />
          : <p className="max-h-32 overflow-y-auto whitespace-pre-wrap break-words text-sm [overflow-wrap:anywhere]">{text}</p>}
        <p className="text-sm">Suggested widget: {widgetRegistry[photo ? "photo" : feed ? "news" : suggestion.type].name}</p>
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy || !capacity} onClick={() => reviewImport()}>Review widget</Button>
          {!photo && <>
            {suggestion.type !== "countdown" && <Button variant="secondary" disabled={busy || !capacity} onClick={() => reviewImport("countdown")}>Prepare Countdown</Button>}
            {suggestion.type === "bookmark" && feed && <Button variant="secondary" disabled={busy || !capacity} onClick={() => reviewImport("bookmark")}>Prepare Bookmark</Button>}
            {suggestion.type !== "note" && <Button variant="secondary" disabled={busy || !capacity} onClick={() => reviewImport("note")}>Prepare Note</Button>}
          </>}
          {!photo && <Button variant="secondary" disabled={busy || !!saved} onClick={() => void saveCapture()}>Save to Capture inbox</Button>}
        </div>
        {saved && <p role="status" className="text-sm">{saved}</p>}
      </div>}
    </section>
    {(["Productivity", "Personal", "Connected"] as const).map(category => <section key={category} className="mt-5 space-y-2">
      <h3 className="text-sm font-bold uppercase tracking-wider text-lifeos-muted">{category}</h3>
      <div className="grid gap-2 sm:grid-cols-2">{widgetTypes.filter(type => widgetRegistry[type].category === category).map(type => {
        const definition = widgetRegistry[type];
        return <article key={type} className="rounded-lg border border-lifeos-border bg-lifeos-surface-secondary p-3">
          <h4 className="font-semibold">{definition.name}</h4>
          <div aria-label="Widget preview" className="mt-2 rounded-md border border-lifeos-divider bg-lifeos-surface px-2 py-1.5 text-sm font-semibold text-lifeos-accent">
            {libraryPreviews[type]}
          </div>
          <p className="mt-1 text-sm text-lifeos-text-secondary">{definition.description}</p>
          <p className="mt-1 text-xs text-lifeos-muted">{definition.fields.length ? definition.fields.join(" · ") : "Ready to add"}</p>
          <Button className="mt-2" variant="secondary" disabled={!capacity || busy} onClick={() => choose(type)}>Add {definition.name}</Button>
        </article>;
      })}</div>
    </section>)}
  </Modal>;
}

const libraryPreviews: Record<WidgetType, string> = {
  habits: "○  Today’s checklist", tasks: "○  Task · Due date", goals: "Goal · Milestones",
  focus: "◷  Session status", atlas: "✦  Suggested next step", progress: "Tasks · Habits · XP", capture: "+  Save an idea",
  countdown: "Days left", note: "A note to yourself", bookmark: "↗  Website", photo: "▧  Image and caption",
  clock: "Device time", "world-clock": "Time in your chosen city",
  weather: "Temperature · Three-day forecast", news: "Headlines · Dates · Source links",
};

export default function DashboardEditor({ widgets, update, close, reset, save, busy }: {
  widgets: WidgetInstance[]; update(widgets: WidgetInstance[]): void; close(): void;
  reset(): void; save(): void; busy: boolean;
}) {
  const [library, setLibrary] = useState(false);
  const [openSettings, setOpenSettings] = useState<string>();
  const [imageBusy, setImageBusy] = useState(false);
  const widgetList = useRef<HTMLOListElement>(null);
  const previousPositions = useRef<Map<string, DOMRect> | null>(null);
  useLayoutEffect(() => {
    const previous = previousPositions.current;
    previousPositions.current = null;
    if (!previous) return;
    const animations: Animation[] = [];
    widgetList.current?.querySelectorAll<HTMLElement>("[data-widget-instance]").forEach(element => {
      const before = previous.get(element.dataset.widgetInstance ?? "");
      if (!before) return;
      const after = element.getBoundingClientRect();
      const x = before.left - after.left;
      const y = before.top - after.top;
      if (x || y) animations.push(element.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: "none" }],
        { duration: 180, easing: "cubic-bezier(.2,.75,.25,1)" }));
    });
    return () => animations.forEach(animation => animation.cancel());
  }, [widgets]);
  const disabled = busy || imageBusy;
  function replace(widget: WidgetInstance) { update(widgets.map(item => item.id === widget.id ? widget : item)); }
  function move(index: number, delta: number) {
    const other = index + delta;
    if (other < 0 || other >= widgets.length) return;
    if (typeof Element.prototype.animate === "function" && !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches &&
        !widgetList.current?.closest('[data-motion="reduced"]')) {
      const positions = new Map<string, DOMRect>();
      widgetList.current?.querySelectorAll<HTMLElement>("[data-widget-instance]").forEach(element => {
        if (element.dataset.widgetInstance) positions.set(element.dataset.widgetInstance, element.getBoundingClientRect());
      });
      previousPositions.current = positions;
    }
    const next = [...widgets];
    [next[other], next[index]] = [next[index], next[other]];
    update(next);
  }
  return <>
    <div className="lifeos-surface-panel flex flex-wrap gap-2 p-3">
      <Button onClick={() => setLibrary(true)} disabled={disabled}>Widget Library</Button>
      <Button onClick={save} disabled={disabled}>Save layout</Button>
      <Button onClick={close} variant="secondary" disabled={disabled}>Cancel changes</Button>
      <Button onClick={reset} variant="secondary" disabled={disabled}>Reset to default</Button>
    </div>
    <ol ref={widgetList} className="nexus-grid">
      {widgets.map((widget, index) => {
        const definition = widgetRegistry[widget.type];
        const settings = openSettings === widget.id;
        return <li data-widget-instance={widget.id} data-widget-size={widget.size} key={widget.id} className="min-w-0">
          <Card>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-lg font-semibold" id={`nexus-edit-${widget.id}`} tabIndex={-1}>{definition.name}</h3>
              <p className="text-xs text-lifeos-muted">Position {index + 1}{widget.hidden ? " · Hidden" : ""}</p>
            </div>
            <p className="mt-1 text-sm text-lifeos-text-secondary">{definition.description}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button variant="secondary" disabled={disabled || index === 0} aria-label={`Move ${definition.name} earlier`} onClick={() => move(index, -1)}>Earlier</Button>
              <Button variant="secondary" disabled={disabled || index === widgets.length - 1} aria-label={`Move ${definition.name} later`} onClick={() => move(index, 1)}>Later</Button>
              <Button variant="secondary" disabled={disabled || definition.sizes.length < 2} aria-label={`Resize ${definition.name}`}
                onClick={() => replace({ ...widget, size: widget.size === "wide" ? "compact" : "wide" })}>{widget.size === "wide" ? "Wide" : "Compact"}</Button>
              <Button variant="secondary" disabled={disabled} aria-label={`${widget.hidden ? "Show" : "Hide"} ${definition.name}`}
                onClick={() => replace({ ...widget, hidden: !widget.hidden })}>{widget.hidden ? "Show" : "Hide"}</Button>
              {definition.fields.length > 0 && <Button variant="secondary" disabled={disabled} aria-expanded={settings}
                onClick={() => setOpenSettings(settings ? undefined : widget.id)}>Configure {definition.name}</Button>}
              <Button variant="ghost" disabled={disabled} aria-label={`Remove ${definition.name}`}
                onClick={() => update(widgets.filter(item => item.id !== widget.id))}>Remove</Button>
            </div>
            {settings && <fieldset disabled={disabled} className="mt-3 min-w-0 space-y-3 rounded-xl bg-lifeos-surface-secondary p-3">
              <legend className="sr-only">{definition.name} settings</legend>
              <Settings widget={widget} update={replace} pending={setImageBusy} />
            </fieldset>}
          </Card>
        </li>;
      })}
    </ol>
    {library && <WidgetLibrary capacity={widgets.length < WIDGET_LIMIT} close={() => setLibrary(false)} add={widget => {
      if (widgets.length >= WIDGET_LIMIT) return;
      update([...widgets, widget]); setLibrary(false);
      setOpenSettings(widget.id);
      requestAnimationFrame(() => document.getElementById(`nexus-edit-${widget.id}`)?.focus());
    }} />}
  </>;
}
