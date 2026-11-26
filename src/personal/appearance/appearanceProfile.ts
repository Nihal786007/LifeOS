import { MAX_PHOTO_BYTES, normalizeAppearance, type Backdrop, type PersonalAppearance } from "./appearancePreferences.ts";
import { wallpaperDimensions } from "./wallpaperImage.ts";

const format = "lifeos-appearance";
export const MAX_APPEARANCE_PROFILE = 2 * Math.ceil(MAX_PHOTO_BYTES / 3) * 4 + 8192;
type ImageData = { mime: string; base64: string };

async function encodeImage(photo?: Blob): Promise<ImageData | undefined> {
  if (!photo) return;
  const bytes = new Uint8Array(await photo.arrayBuffer());
  wallpaperDimensions(bytes.buffer, photo.type);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return { mime: photo.type, base64: btoa(binary) };
}

export async function exportAppearanceProfile(appearance: PersonalAppearance) {
  const settings = normalizeAppearance(appearance);
  const backdrop = async (scene: Backdrop) => ({ ...scene, photo: await encodeImage(scene.photo) });
  const [light, dark] = await Promise.all([backdrop(settings.light), backdrop(settings.dark)]);
  return JSON.stringify({ format, version: 1, settings: { ...settings, light, dark } });
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("Invalid appearance profile.");
  return value as Record<string, unknown>;
}

function decodeImage(value: unknown) {
  if (value === undefined) return;
  const { mime, base64 } = record(value);
  if (Object.keys(record(value)).length !== 2 || typeof mime !== "string" || typeof base64 !== "string" ||
      base64.length > Math.ceil(MAX_PHOTO_BYTES / 3) * 4 || base64.length % 4 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) throw Error("Invalid wallpaper image.");
  const bytes = Uint8Array.from(atob(base64), item => item.charCodeAt(0));
  if (!bytes.length || bytes.length > MAX_PHOTO_BYTES) throw Error("Wallpaper is too large.");
  wallpaperDimensions(bytes.buffer, mime);
  return new Blob([bytes], { type: mime });
}

/** Import only the device settings schema. Domain records and external URLs have no place here. */
export function importAppearanceProfile(text: string) {
  if (text.length > MAX_APPEARANCE_PROFILE) throw Error("Appearance profile is too large.");
  const root = record(JSON.parse(text));
  if (Object.keys(root).length !== 3 || root.format !== format || root.version !== 1) throw Error("Unsupported appearance profile.");
  const raw = record(root.settings);
  const light = record(raw.light), dark = record(raw.dark);
  const normalized = normalizeAppearance({ ...raw, light: { ...light, photo: decodeImage(light.photo) }, dark: { ...dark, photo: decodeImage(dark.photo) } });
  function validate(source: Record<string, unknown>, target: Record<string, unknown>, excluded: string[]) {
    const keys = Object.keys(source).filter(key => !excluded.includes(key));
    const expected = Object.keys(target).filter(key => !excluded.includes(key) && target[key] !== undefined);
    if (keys.length !== expected.length || keys.some(key => !expected.includes(key) || source[key] !== target[key])) {
      throw Error("Invalid appearance setting.");
    }
  }
  validate(raw, { ...normalized }, ["light", "dark"]);
  validate(light, { ...normalized.light }, ["photo"]);
  validate(dark, { ...normalized.dark }, ["photo"]);
  return normalized;
}
