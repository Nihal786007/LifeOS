import { wallpaperDimensions } from "../appearance/wallpaperImage.ts";
import { connectorKey, validFeed, validWeather, type ConnectorRequest, type FeedConfig, type WeatherConfig } from "../connectors/contracts.ts";

export const DASHBOARD_DATASET = "dashboard-layout";
export const DASHBOARD_ID = "current";
export const WIDGET_LIMIT = 16;
export const PHOTO_IMAGE_LIMIT = 512 * 1024;
export const WIDGET_IMAGE_BUDGET = 2 * 1024 * 1024;

const brief = ["habits", "tasks", "goals", "focus", "atlas", "progress", "capture"] as const;
type NativeWidget = typeof brief[number];
export const widgetTypes = [...brief, "countdown", "note", "bookmark", "photo", "clock", "world-clock", "weather", "news"] as const;
export type WidgetType = typeof widgetTypes[number];
export type WidgetSize = "compact" | "wide";
export type WidgetImage = { mime: "image/jpeg" | "image/png" | "image/webp"; base64: string };
type Configs = Record<NativeWidget | "clock", Record<string, never>> & {
  countdown: { title: string; date: string; time: string; zone: string; url: string; image?: WidgetImage; reviewedAt?: string };
  note: { text: string };
  bookmark: { title: string; url: string; description: string; reviewedAt?: string };
  photo: { caption: string; image?: WidgetImage };
  "world-clock": { label: string; zone: string };
  weather: WeatherConfig;
  news: FeedConfig;
};
type Widget<T extends WidgetType> = {
  id: string; type: T; version: 1; size: WidgetSize; hidden: boolean; config: Configs[T];
};
export type WidgetInstance = { [T in WidgetType]: Widget<T> }[WidgetType];
export type DashboardRow = { version: 1; owner: string; revision: number; widgets: WidgetInstance[] | null };
export type ConnectedWidget = Extract<WidgetInstance, { type: "weather" | "news" }>;
export const CONNECTOR_CACHE = "connector-cache";
export function isConnected(widget: WidgetInstance): widget is ConnectedWidget {
  return widget.type === "weather" || widget.type === "news";
}
export function withConnection(widget: ConnectedWidget, enabled: boolean): ConnectedWidget {
  return widget.type === "weather" ? { ...widget, config: { ...widget.config, enabled } }
    : { ...widget, config: { ...widget.config, enabled } };
}
export function connectorRequest(widget: ConnectedWidget): ConnectorRequest {
  return widget.type === "weather" ? { type: "weather", latitude: Number(widget.config.latitude), longitude: Number(widget.config.longitude) }
    : { type: "news", feed: widget.config.feed };
}
export function widgetSourceKey(widget: ConnectedWidget) { return connectorKey(connectorRequest(widget)); }

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
const fields = (value: Record<string, unknown>, allowed: string[]) => Object.keys(value).every(key => allowed.includes(key));
const short = (value: unknown, limit: number): value is string =>
  typeof value === "string" && value.length <= limit && !value.includes("\u0000");

export function safeWidgetUrl(value: unknown): string | undefined {
  if (!short(value, 2048) || /[\s\\]/.test(value) || !/^https?:\/\//i.test(value)) return;
  try {
    const url = new URL(value);
    if (url.username || url.password || !url.hostname) return;
    return url.href;
  } catch { return; }
}

export function validWidgetDate(date: unknown): date is string {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date < "1900-01-01") return false;
  const parsed = Date.parse(date + "T00:00:00Z");
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === date;
}

export function validWidgetZone(zone: unknown): zone is string {
  if (!short(zone, 64) || !/^[A-Za-z][A-Za-z0-9_+/-]*$/.test(zone)) return false;
  try { new Intl.DateTimeFormat("en", { timeZone: zone }); return true; } catch { return false; }
}

function validImage(value: unknown): value is WidgetImage {
  if (!object(value) || !fields(value, ["mime", "base64"]) || !["image/jpeg", "image/png", "image/webp"].includes(String(value.mime)) ||
      typeof value.base64 !== "string" || value.base64.length > Math.ceil(PHOTO_IMAGE_LIMIT / 3) * 4 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(value.base64)) return false;
  try {
    const raw = atob(value.base64);
    if (raw.length > PHOTO_IMAGE_LIMIT || btoa(raw) !== value.base64) return false;
    const bytes = Uint8Array.from(raw, character => character.charCodeAt(0));
    wallpaperDimensions(bytes.buffer, String(value.mime));
    return true;
  } catch { return false; }
}

function validConfig(type: WidgetType, config: unknown) {
  if (!object(config)) return false;
  if (type === "weather") return validWeather(config);
  if (type === "news") return validFeed(config);
  const review = config.reviewedAt === undefined || validWidgetDate(config.reviewedAt);
  if (type === "note") return fields(config, ["text"]) && short(config.text, 1600) && !!config.text.trim();
  if (type === "bookmark") return review && fields(config, ["title", "url", "description", "reviewedAt"]) && short(config.title, 100) &&
    !!config.title.trim() && !!safeWidgetUrl(config.url) && short(config.description, 320);
  if (type === "photo") return fields(config, ["caption", "image"]) && short(config.caption, 120) && validImage(config.image);
  if (type === "world-clock") return fields(config, ["label", "zone"]) && short(config.label, 80) && validWidgetZone(config.zone);
  if (type === "countdown") return review && fields(config, ["title", "date", "time", "zone", "url", "image", "reviewedAt"]) &&
    short(config.title, 100) && !!config.title.trim() && validWidgetDate(config.date) &&
    typeof config.time === "string" && (config.time === "" || /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(config.time)) &&
    validWidgetZone(config.zone) && (config.url === "" || !!safeWidgetUrl(config.url)) &&
    (config.image === undefined || validImage(config.image));
  return Object.keys(config).length === 0;
}

export function validWidgets(value: unknown): value is WidgetInstance[] {
  if (!Array.isArray(value) || value.length > WIDGET_LIMIT) return false;
  const ids = new Set<string>();
  let imageBytes = 0;
  for (const entry of value) {
    if (!object(entry) || !fields(entry, ["id", "type", "version", "size", "hidden", "config"]) ||
        typeof entry.id !== "string" || !uuid.test(entry.id) || ids.has(entry.id) || entry.version !== 1 ||
        !widgetTypes.some(type => type === entry.type) || (entry.size !== "compact" && entry.size !== "wide") ||
        typeof entry.hidden !== "boolean" || !validConfig(entry.type as WidgetType, entry.config)) return false;
    const config = entry.config as { image?: WidgetImage };
    imageBytes += Math.ceil((config.image?.base64.length ?? 0) * .75);
    if (imageBytes > WIDGET_IMAGE_BUDGET) return false;
    ids.add(entry.id);
  }
  return true;
}

export function validDashboardRow(row: unknown, owner: string): row is DashboardRow {
  return object(row) && fields(row, ["version", "owner", "revision", "widgets"]) && row.version === 1 &&
    row.owner === owner && typeof row.revision === "number" && Number.isSafeInteger(row.revision) && row.revision >= 1 &&
    (row.widgets === null || validWidgets(row.widgets));
}

export function newWidget(type: WidgetType): WidgetInstance {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const configurations = {
    countdown: { title: "", date: "", time: "", zone, url: "" }, note: { text: "" },
    bookmark: { title: "", url: "", description: "" }, photo: { caption: "" },
    "world-clock": { label: "", zone },
    weather: { city: "", latitude: "", longitude: "", enabled: false, interval: "manual" },
    news: { feed: "nasa-news", category: "", enabled: false, interval: "manual" },
  };
  const config = type in configurations ? configurations[type as keyof typeof configurations] : {};
  return { id: crypto.randomUUID(), type, version: 1, size: "compact", hidden: false, config } as WidgetInstance;
}

function inZone(date: Date, zone: string) {
  const parts = new Intl.DateTimeFormat("sv-SE", {
    timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find(part => part.type === type)?.value;
  return { day: [get("year"), get("month"), get("day")].join("-"), time: [get("hour"), get("minute")].join(":") };
}

export function localWidgetDay(now: Date, zone: string) { return inZone(now, zone).day; }

export function countdownState(config: Configs["countdown"], now: Date) {
  const local = inZone(now, config.zone);
  const days = Math.round((Date.parse(config.date) - Date.parse(local.day)) / 86_400_000);
  // Compare local wall time. A skipped clock time elapses at the next valid
  // wall time; on a repeated hour the first occurrence is the target.
  if (days !== 0 || !config.time) return { days, elapsed: days < 0 };
  const base = Date.parse(config.date + "T" + config.time + ":00Z");
  const offsetAt = (instant: number) => {
    const wall = inZone(new Date(instant), config.zone);
    return Date.parse(wall.day + "T" + wall.time + ":00Z") - instant;
  };
  const candidates = [base - 86_400_000, base, base + 86_400_000].map(time => base - offsetAt(time))
    .filter(time => { const wall = inZone(new Date(time), config.zone); return wall.day === config.date && wall.time === config.time; });
  return { days, elapsed: candidates.length ? now.getTime() >= Math.min(...candidates) : local.time >= config.time };
}

export function classifyWidgetImport(text: string) {
  const value = text.trim().slice(0, 1600);
  const url = safeWidgetUrl(value);
  if (url) return { type: "bookmark", url } as const;
  const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const monthPattern = months.join("|");
  const named = new RegExp(`\\b(?:(${monthPattern}) (\\d{1,2}),?|(\\d{1,2}) (${monthPattern})) (\\d{4})\\b`, "gi");
  const explicit = [...value.matchAll(named)].map(([, monthFirst, dayAfter, dayFirst, monthAfter, year]) => {
    const name = (monthFirst || monthAfter).toLowerCase();
    const month = months.findIndex(item => item.toLowerCase() === name) + 1;
    return `${year}-${String(month).padStart(2, "0")}-${(dayAfter || dayFirst).padStart(2, "0")}`;
  });
  const dates = [...new Set([...value.match(/\b\d{4}-\d{2}-\d{2}\b/g) ?? [], ...explicit].filter(validWidgetDate))];
  return dates.length === 1 ? { type: "countdown", date: dates[0] } as const : { type: "note" } as const;
}
