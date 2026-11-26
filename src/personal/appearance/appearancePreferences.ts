export const scenes = ["default", "aurora", "dusk", "paper", "solid", "gradient", "photo"] as const;
export const accents = ["ocean", "violet", "jade", "amber"] as const;
export type Scene = typeof scenes[number];
export type Accent = typeof accents[number];
export type Palette = "light" | "dark";
export const openingChoices = ["automatic", "full", "short", "off"] as const;
export type OpeningChoice = typeof openingChoices[number];

export interface Backdrop {
  scene: Scene;
  color: string;
  secondColor: string;
  fit: "cover" | "contain";
  x: number;
  y: number;
  scale: number;
  dim: number;
  blur: number;
  brightness: number;
  photo?: Blob;
}

export interface PersonalAppearance {
  light: Backdrop;
  dark: Backdrop;
  accent: Accent;
  customAccent?: string;
  density: "comfortable" | "compact";
  motion: "system" | "reduced";
  opening: OpeningChoice;
  glass: boolean;
  opacity: number;
  sidebarOpacity: number;
  buttonGlass: number;
  surfaceTint: number;
}

export const MAX_PHOTO_BYTES = 3 * 1024 * 1024;
export const MIN_GLASS_OPACITY = 66;
const imageTypes = ["image/jpeg", "image/png", "image/webp"];
export const photoFormats = imageTypes.join(",");
const shade: Record<Palette, string> = { light: "#eef3f8", dark: "#101722" };

export function defaultBackdrop(palette: Palette): Backdrop {
  return { scene: "default", color: shade[palette], secondColor: palette === "dark" ? "#243d59" : "#bfcfec",
    fit: "cover", x: 50, y: 50, scale: 100, dim: 22, blur: 0, brightness: 100 };
}

export function defaultAppearance(): PersonalAppearance {
  return { light: defaultBackdrop("light"), dark: defaultBackdrop("dark"), accent: "ocean", customAccent: undefined,
    density: "comfortable", motion: "system", opening: "automatic", glass: false, opacity: 100, sidebarOpacity: 100,
    buttonGlass: 50, surfaceTint: 0 };
}

export function wallpaperGlass(appearance: PersonalAppearance, palette: Palette): PersonalAppearance {
  return { ...appearance, glass: true, opacity: 68, sidebarOpacity: 70,
    [palette]: { ...appearance[palette], fit: "cover", dim: 0, blur: 0 } };
}

const object = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};
const number = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === "number" && Number.isFinite(value) ? Math.max(min, Math.min(max, Math.round(value))) : fallback;
const color = (value: unknown, fallback: string) => typeof value === "string" && /^#[a-f0-9]{6}$/i.test(value) ? value : fallback;
export const hexAccent = (value: unknown) => color(value, "").toLowerCase() || undefined;

function backdrop(value: unknown, tone: Palette): Backdrop {
  const input = object(value), fallback = defaultBackdrop(tone);
  const photo = input.photo instanceof Blob && imageTypes.includes(input.photo.type) &&
    input.photo.size > 0 && input.photo.size <= MAX_PHOTO_BYTES ? input.photo : undefined;
  const scene = scenes.find(item => item === input.scene && (item !== "photo" || !!photo)) ?? "default";
  return { scene, photo, color: color(input.color, fallback.color), secondColor: color(input.secondColor, fallback.secondColor),
    fit: input.fit === "contain" ? "contain" : "cover", x: number(input.x, 0, 100, 50), y: number(input.y, 0, 100, 50),
    scale: number(input.scale, 100, 175, 100),
    dim: number(input.dim, 0, 100, 22), blur: number(input.blur, 0, 12, 0), brightness: number(input.brightness, 65, 115, 100) };
}

export function normalizeAppearance(value: unknown): PersonalAppearance {
  const input = object(value);
  return { light: backdrop(input.light, "light"), dark: backdrop(input.dark, "dark"),
    accent: accents.find(choice => input.accent === choice) ?? "ocean", customAccent: hexAccent(input.customAccent),
    density: input.density === "compact" ? "compact" : "comfortable",
    motion: input.motion === "reduced" ? "reduced" : "system", glass: input.glass === true,
    opening: openingChoices.find(choice => input.opening === choice) ?? "automatic",
    opacity: number(input.opacity, MIN_GLASS_OPACITY, 100, 100),
    sidebarOpacity: number(input.sidebarOpacity, MIN_GLASS_OPACITY, 100, 100),
    buttonGlass: number(input.buttonGlass, 0, 100, 50), surfaceTint: number(input.surfaceTint, 0, 100, 0) };
}

export const accentColors: Record<Palette, Record<Accent, string>> = {
  dark: { ocean: "#79c4db", violet: "#c1b0f5", jade: "#82d2b3", amber: "#edc287" },
  light: { ocean: "#0e536a", violet: "#533883", jade: "#1a5b45", amber: "#6b421c" },
};

const rgb = (hex: string) => [1, 3, 5].map(offset => Number.parseInt(hex.slice(offset, offset + 2), 16));
const luminance = (hex: string) => rgb(hex).reduce((sum, channel, index) => {
  const value = channel / 255;
  const linear = value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
  return sum + linear * [.2126, .7152, .0722][index];
}, 0);
export function accentContrast(a: string, b: string) {
  const [one, two] = [luminance(a), luminance(b)].sort((left, right) => right - left);
  return (one + .05) / (two + .05);
}

export function readableAccent(requested: string, palette: Palette) {
  const background = palette === "dark" ? "#4a5059" : "#c4c9d2";
  const target = palette === "dark" ? 255 : 0;
  const original = rgb(requested);
  let value = requested;
  for (let step = 1; step <= 100 && accentContrast(value, background) < 4.5; step++) {
    value = "#" + original.map(channel => Math.round(channel + (target - channel) * step / 100).toString(16).padStart(2, "0")).join("");
  }
  const foreground = accentContrast(value, "#000000") >= accentContrast(value, "#ffffff") ? "#000000" : "#ffffff";
  return { value, foreground, adjusted: value !== requested };
}

const presets: Record<Palette, Record<"aurora" | "dusk" | "paper", string>> = {
  dark: {
    aurora: "radial-gradient(ellipse at 78% 5%, #17465b, transparent 62%), linear-gradient(145deg, #101723, #262446)",
    dusk: "radial-gradient(ellipse at 78% 28%, #533748, transparent 60%), linear-gradient(165deg, #201c33, #121824)",
    paper: "linear-gradient(145deg, #2a3240, #111923 65%)",
  },
  light: {
    aurora: "radial-gradient(ellipse at 78% 5%, #a1d9e0, transparent 62%), linear-gradient(145deg, #edf4f9, #dedaf3)",
    dusk: "radial-gradient(ellipse at 78% 28%, #e4bec3, transparent 60%), linear-gradient(165deg, #e0daee, #f3f4fa)",
    paper: "linear-gradient(145deg, #f7efe1, #eff4f9 65%)",
  },
};

export function background(scene: Backdrop, palette: Palette) {
  switch (scene.scene) {
    case "aurora":
    case "dusk":
    case "paper": return presets[palette][scene.scene];
    case "solid": return scene.color;
    case "gradient": return `linear-gradient(145deg, ${scene.color}, ${scene.secondColor})`;
    default: return "var(--lifeos-app)";
  }
}

export function scrimOpacity(scene: Backdrop, palette: Palette, glass = false) {
  // In photo glass mode the translucent surfaces provide the remaining tint.
  const strength = scene.scene === "photo" && glass ? .46 : palette === "dark" ? .84 : .85;
  if (scene.scene === "default") return 0;
  if (scene.scene === "aurora" || scene.scene === "dusk" || scene.scene === "paper") return .20 + scene.dim * .008;
  return strength + (1 - strength) * scene.dim / 100;
}
