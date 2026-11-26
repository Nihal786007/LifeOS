export const echoPreferencesKey = "lifeos-personal-voice-v1";

export const defaultEchoPreferences = {
  enabled: false, muted: false, voice: "", language: "en-US", address: "",
  rate: 1, volume: .8, morning: false, evening: false, focus: false, microphone: false,
  privacy: true, quiet: false, quietFrom: "22:00", quietUntil: "07:00",
};
export type EchoPreferences = typeof defaultEchoPreferences;

const validClock = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
export function normalizeEchoPreferences(raw: unknown): EchoPreferences {
  const row = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const bounded = (value: unknown, low: number, high: number, fallback: number) =>
    typeof value === "number" && Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : fallback;
  return {
    enabled: row.enabled === true, muted: row.muted === true,
    voice: typeof row.voice === "string" && row.voice.length <= 512 ? row.voice : "",
    language: typeof row.language === "string" && /^[a-z]{2,3}(?:-[a-zA-Z0-9]{2,8}){0,3}$/.test(row.language) ? row.language : "en-US",
    address: typeof row.address === "string" ? row.address.replace(/[^\p{L}\p{M}\p{N} .’'-]/gu, "").trim().slice(0, 32) : "",
    rate: bounded(row.rate, .6, 1.6, 1), volume: bounded(row.volume, 0, 1, .8),
    morning: row.morning === true, evening: row.evening === true, focus: row.focus === true,
    microphone: row.microphone === true, privacy: row.privacy !== false, quiet: row.quiet === true,
    quietFrom: typeof row.quietFrom === "string" && validClock.test(row.quietFrom) ? row.quietFrom : "22:00",
    quietUntil: typeof row.quietUntil === "string" && validClock.test(row.quietUntil) ? row.quietUntil : "07:00",
  };
}

export function readEchoPreferences(storage: Pick<Storage, "getItem">): EchoPreferences {
  try { return normalizeEchoPreferences(JSON.parse(storage.getItem(echoPreferencesKey) ?? "null")); }
  catch { return { ...defaultEchoPreferences }; }
}

export function readDeviceEchoPreferences(): EchoPreferences {
  try { return readEchoPreferences(window.localStorage); }
  catch { return { ...defaultEchoPreferences }; }
}

export function quietNow(settings: EchoPreferences, now: Date) {
  if (!settings.quiet) return false;
  const hhmm = [now.getHours(), now.getMinutes()].map(value => String(value).padStart(2, "0")).join(":");
  const { quietFrom: start, quietUntil: end } = settings;
  return start === end || (start < end ? hhmm >= start && hhmm < end : hhmm >= start || hhmm < end);
}

export function speechAllowed(settings: EchoPreferences, now: Date, automatic: boolean) {
  return settings.enabled && !settings.muted && settings.volume > 0 && !quietNow(settings, now) &&
    (!automatic || !settings.privacy);
}
