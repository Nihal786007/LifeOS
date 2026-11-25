export const feeds = {
  "nasa-news": { name: "NASA News Releases", url: "https://www.nasa.gov/news-release/feed/" },
  "nasa-recent": { name: "NASA Recently Published", url: "https://www.nasa.gov/feed/" },
} as const;

export const weatherSource = {
  name: "Open-Meteo",
  url: "https://api.open-meteo.com/v1/forecast",
  attribution: "https://open-meteo.com/",
} as const;

export type FeedId = keyof typeof feeds;
export type RefreshInterval = "manual" | "hourly" | "daily";
type Preferences = { enabled: boolean; interval: RefreshInterval };
export type WeatherConfig = Preferences & { city: string; latitude: string; longitude: string };
export type FeedConfig = Preferences & { feed: FeedId; category: string };
export type ConnectorRequest =
  | { type: "weather"; latitude: number; longitude: number }
  | { type: "news"; feed: FeedId };
export type ExternalInformation =
  | { type: "weather"; current: { temperature: number; code: number }; daily: { day: string; low: number; high: number; code: number }[] }
  | { type: "news"; articles: { title: string; url: string; published: string | null; summary: string }[] };

export const policies = {
  manual: 0, hourly: 3_600_000, daily: 86_400_000,
} satisfies Record<RefreshInterval, number>;

export const cities = [
  ["New Delhi", "28.61", "77.21"], ["Mumbai", "19.08", "72.88"], ["Kolkata", "22.57", "88.36"],
  ["Bengaluru", "12.97", "77.59"], ["Berlin", "52.52", "13.41"], ["London", "51.51", "-0.13"],
  ["New York", "40.71", "-74.01"], ["Singapore", "1.35", "103.82"],
] as const;

const short = (value: unknown, limit: number): value is string =>
  typeof value === "string" && value.length <= limit &&
  [...value].every(character => character.charCodeAt(0) >= 32 && character.charCodeAt(0) !== 127);
export const connectorObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype;
const numeric = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
const codeValid = (value: unknown): value is number => numeric(value, 0, 99) && Number.isInteger(value) &&
  [0, 1, 2, 3, 45, 48, 51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 71, 73, 75, 77, 80, 81, 82, 85, 86, 95, 96, 99].includes(value);
const isoDay = (value: unknown): value is string => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value;
};
const isoInstant = (value: unknown): value is string => typeof value === "string" &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
const coordinate = (value: unknown, max: number): value is string =>
  typeof value === "string" && /^-?\d{1,3}(?:\.\d{1,2})?$/.test(value) && numeric(Number(value), -max, max);
const prefs = (value: Record<string, unknown>) => typeof value.enabled === "boolean" &&
  (value.interval === "manual" || value.interval === "hourly" || value.interval === "daily");
export const validFeedId = (value: unknown): value is FeedId => typeof value === "string" && Object.hasOwn(feeds, value);

export function validWeather(config: unknown): config is WeatherConfig {
  return connectorObject(config) && Object.keys(config).length === 5 && prefs(config) &&
    short(config.city, 80) && !!config.city.trim() && coordinate(config.latitude, 90) && coordinate(config.longitude, 180);
}
export function validFeed(config: unknown): config is FeedConfig {
  return connectorObject(config) && Object.keys(config).length === 4 && prefs(config) &&
    validFeedId(config.feed) && short(config.category, 50);
}
export function feedFromUrl(url: string): FeedId | undefined {
  return (Object.keys(feeds) as FeedId[]).find(id => feeds[id].url === url.trim());
}
export function connectorKey(request: ConnectorRequest): string {
  return request.type === "weather" ? `weather:${request.latitude},${request.longitude}` : request.feed;
}
export function allowedArticleUrl(value: unknown): value is string {
  if (!short(value, 700) || /[\s\\]/.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && ["www.nasa.gov", "science.nasa.gov"].includes(url.host) &&
      !url.username && !url.password;
  } catch { return false; }
}
export function validInformation(value: unknown): value is ExternalInformation {
  if (!connectorObject(value)) return false;
  if (value.type === "news") {
    return Object.keys(value).length === 2 && Array.isArray(value.articles) && value.articles.length > 0 && value.articles.length <= 8 &&
      value.articles.every(article => connectorObject(article) && Object.keys(article).length === 4 &&
        short(article.title, 180) && !!article.title && allowedArticleUrl(article.url) && short(article.summary, 160) &&
        (article.published === null || isoInstant(article.published)));
  }
  if (value.type !== "weather" || Object.keys(value).length !== 3 || !connectorObject(value.current) ||
      Object.keys(value.current).length !== 2 || !numeric(value.current.temperature, -100, 80) || !codeValid(value.current.code)) return false;
  return Array.isArray(value.daily) && value.daily.length === 3 && value.daily.every((day, i, rows) =>
    connectorObject(day) && Object.keys(day).length === 4 && isoDay(day.day) && (!i || day.day > rows[i - 1].day) &&
    numeric(day.low, -100, 80) && numeric(day.high, day.low, 80) && codeValid(day.code));
}

export function normalizeWeather(value: unknown): ExternalInformation | undefined {
  if (!connectorObject(value) || !connectorObject(value.current) || !connectorObject(value.daily) ||
      !connectorObject(value.current_units) || !connectorObject(value.daily_units) ||
      value.current_units.temperature_2m !== "°C" || value.daily_units.temperature_2m_min !== "°C" ||
      value.daily_units.temperature_2m_max !== "°C") return;
  const { time, temperature_2m_min: low, temperature_2m_max: high, weather_code: codes } = value.daily;
  if (!Array.isArray(time) || time.length !== 3 || !Array.isArray(low) || !Array.isArray(high) || !Array.isArray(codes) ||
      low.length !== 3 || high.length !== 3 || codes.length !== 3) return;
  const result = { type: "weather", current: { temperature: value.current.temperature_2m, code: value.current.weather_code },
    daily: time.map((day, i) => ({ day, low: low[i], high: high[i], code: codes[i] })) };
  if (validInformation(result)) return result;
}

export function retryDelay(failures: number, retryAfterMs: number, limited: boolean) {
  const bounded = Math.min(3_600_000, 60_000 * 2 ** Math.max(0, Math.min(6, failures)));
  return Math.max(bounded, limited ? 300_000 : 0, Math.min(86_400_000, Math.max(0, retryAfterMs)));
}
