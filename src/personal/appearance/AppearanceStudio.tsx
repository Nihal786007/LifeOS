import { useEffect, useRef, useState } from "react";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import { useTheme } from "../../theme/themeContext";
import { usePersonalAppearance } from "./appearanceContext";
import { accentColors, accents, background, defaultAppearance, defaultBackdrop, hexAccent, readableAccent, MIN_GLASS_OPACITY, openingChoices, photoFormats, scenes, wallpaperGlass, type Backdrop, type Palette, type PersonalAppearance, type Scene } from "./appearancePreferences";
import { optimizeWallpaper } from "./wallpaperImage";

const labels: Record<Scene, string> = {
  default: "Default", aurora: "Blue hour", dusk: "Dusk", paper: "Paper", solid: "Solid color", gradient: "Gradient", photo: "My image",
};
const controls = [
  ["x", "Horizontal position", 0, 100], ["y", "Vertical position", 0, 100], ["scale", "Wallpaper zoom", 100, 175],
  ["dim", "Dim wallpaper", 0, 100],
  ["blur", "Blur", 0, 12], ["brightness", "Brightness", 65, 115],
] as const;

export function AppearanceStudio() {
  const theme = useTheme();
  const appearance = usePersonalAppearance();
  const [tone, setTone] = useState<Palette>();
  const [importing, setImporting] = useState(false);
  const [imageMessage, setImageMessage] = useState("");
  const [hexInput, setHexInput] = useState<string>();
  const [profileMessage, setProfileMessage] = useState("");
  const [profileError, setProfileError] = useState(false);
  const queued = useRef(false);
  const generation = useRef(0);
  useEffect(() => () => { generation.current++; }, []);
  if (!appearance) return null;
  const { draft, setDraft, locked, busy } = appearance;
  const palette = tone ?? theme.resolvedTheme;
  const scene = draft[palette];
  const rawAccent = draft.customAccent ?? accentColors[theme.resolvedTheme][draft.accent];
  const custom = draft.customAccent && readableAccent(draft.customAccent, theme.resolvedTheme);
  const change = (values: Partial<Backdrop>) => setDraft({ ...draft, [palette]: { ...scene, ...values } });
  async function upload(file: File | undefined) {
    if (!file || queued.current) return;
    queued.current = true;
    const request = ++generation.current;
    setImporting(true); setImageMessage("");
    try {
      const photo = await optimizeWallpaper(file);
      if (request === generation.current) {
        const next: PersonalAppearance = { ...draft, [palette]: { ...scene, scene: "photo", photo } };
        const untouched = !scene.photo && !draft.glass && draft.opacity === 100 && draft.sidebarOpacity === 100;
        setDraft(untouched ? wallpaperGlass(next, palette) : next);
      }
    }
    catch { if (request === generation.current) setImageMessage("Image unavailable. Choose a JPEG, PNG or WebP under 12 MB and 24 megapixels."); }
    finally { if (request === generation.current) { queued.current = false; setImporting(false); } }
  }
  function downloadPhoto() {
    if (!scene.photo) return;
    const url = URL.createObjectURL(scene.photo);
    const link = document.createElement("a");
    link.href = url; link.download = `LifeOS-${palette}-wallpaper.${scene.photo.type.split("/")[1]}`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 5_000);
  }
  async function shareAppearance(file?: File, exporting = false) {
    if ((!file && !exporting) || queued.current) return;
    queued.current = true;
    const request = ++generation.current;
    setImporting(true); setProfileMessage(""); setProfileError(false);
    try {
      const { exportAppearanceProfile, importAppearanceProfile, MAX_APPEARANCE_PROFILE } = await import("./appearanceProfile");
      if (exporting) {
        const encoded = await exportAppearanceProfile(draft);
        if (request !== generation.current) return;
        const url = URL.createObjectURL(new Blob([encoded], { type: "application/json" }));
        const link = document.createElement("a");
        link.href = url; link.download = "lifeos-appearance.json"; link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 5000);
        setProfileMessage("Appearance profile downloaded.");
      } else if (file) {
        if (file.size > MAX_APPEARANCE_PROFILE) throw Error("Profile too large");
        const next = importAppearanceProfile(await file.text());
        for (const backdrop of [next.light, next.dark]) if (backdrop.photo) {
          const bitmap = await createImageBitmap(backdrop.photo);
          bitmap.close();
        }
        if (request !== generation.current) return;
        setHexInput(undefined);
        setDraft(next);
        setProfileMessage("Profile loaded into preview. Save appearance to keep it.");
      }
    } catch {
      if (request === generation.current) { setProfileError(true); setProfileMessage("The appearance profile could not be read or written."); }
    } finally {
      if (request === generation.current) { queued.current = false; setImporting(false); }
    }
  }
  return <Card className="aurora-studio scroll-mt-4" >
    <section id="personal-appearance" tabIndex={-1} aria-labelledby="appearance-heading">
      <h2 id="appearance-heading" className="text-xl font-bold">Appearance Studio Pro</h2>
      <div className="mt-4 flex flex-wrap gap-2" aria-label="App theme">
        {(["light", "dark", "system"] as const).map(value => <Button key={value} variant="secondary"
          aria-pressed={theme.preference === value} onClick={() => theme.setPreference(value)} className="capitalize">{value}</Button>)}
      </div>
      <fieldset className="mt-5 flex flex-wrap items-end gap-3" disabled={locked || busy || importing}>
        <legend className="mb-2 text-sm font-semibold">Opening sequence</legend>
        <label className="block min-w-0 text-sm">Play on startup
          <select className="lifeos-field mt-1 block max-w-full" value={draft.opening} onChange={event => {
            const opening = openingChoices.find(choice => choice === event.target.value);
            if (opening) setDraft({ ...draft, opening });
          }}>
            <option value="automatic">Full first, then short</option>
            <option value="full">Full</option><option value="short">Short</option><option value="off">Off</option>
          </select>
        </label>
        <Button type="button" variant="secondary" onClick={appearance.replayOpening}>Replay opening</Button>
      </fieldset>
      <fieldset disabled={locked || busy || importing} className="mt-5 space-y-4">
        <legend className="mb-2 text-sm font-semibold">Wallpaper</legend>
        <label className="block text-sm">Customize for
          <select className="lifeos-field mt-1 block max-w-full" value={palette} onChange={event => setTone(event.target.value === "dark" ? "dark" : "light")}>
            <option value="light">Light theme</option><option value="dark">Dark theme</option>
          </select>
        </label>
        {palette !== theme.resolvedTheme && <p className="text-sm text-lifeos-muted">Switch to {palette} above to see this wallpaper in the workspace.</p>}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {scenes.map(value => <Button key={value} variant="secondary" className="min-w-0 !px-2"
            disabled={value === "photo" && !scene.photo} aria-pressed={scene.scene === value}
            onClick={() => change({ scene: value })}>
            <span aria-hidden="true" className="size-4 shrink-0 rounded-md border border-lifeos-border"
              style={{ background: background({ ...scene, scene: value }, palette) }} />{labels[value]}</Button>)}
        </div>
        <label className="block text-sm">
          Upload wallpaper
          <input className="mt-1 block w-full rounded-lg border border-lifeos-border bg-lifeos-input p-2 text-sm" type="file" accept={photoFormats}
            onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; void upload(file); }} />
        </label>
        {(scene.photo || scene.scene !== "default") && <div className="flex flex-wrap gap-2">
          {scene.scene === "photo" && <>
            <Button variant="secondary" onClick={() => setDraft(wallpaperGlass(draft, palette))}>Wallpaper glass</Button>
            <Button variant="secondary" onClick={() => setDraft({ ...draft, [palette === "dark" ? "light" : "dark"]: { ...scene } })}>Use image in both themes</Button>
          </>}
          {scene.photo && <Button variant="secondary" onClick={downloadPhoto}>Download wallpaper</Button>}
          {scene.photo && <Button variant="ghost" onClick={() => change({
            scene: scene.scene === "photo" ? "default" : scene.scene, photo: undefined,
          })}>Remove wallpaper</Button>}
          <Button variant="ghost" onClick={() => change(defaultBackdrop(palette))}>Reset wallpaper</Button>
        </div>}
        {(scene.scene === "solid" || scene.scene === "gradient") && <div className="flex flex-wrap gap-4 text-sm">
          <label>Color <input type="color" value={scene.color} onChange={event => change({ color: event.target.value })} /></label>
          {scene.scene === "gradient" && <label>Second color <input type="color" value={scene.secondColor}
            onChange={event => change({ secondColor: event.target.value })} /></label>}
        </div>}
        <fieldset className="min-w-0">
          <legend className="mb-2 text-sm font-semibold">Accent</legend>
          <div className="flex flex-wrap gap-2">
            {accents.map(color => <Button key={color} variant="secondary" className="capitalize" aria-pressed={!draft.customAccent && draft.accent === color}
              onClick={() => { setHexInput(undefined); setDraft({ ...draft, accent: color, customAccent: undefined }); }}>
              <span className="size-3 rounded-full border border-lifeos-border" aria-hidden="true" style={{ background: accentColors[theme.resolvedTheme][color] }} />{color}
            </Button>)}
          </div>
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <label className="block text-sm">Custom accent<input className="mt-1 block size-11" type="color" value={rawAccent}
              onChange={event => { setHexInput(undefined); setDraft({ ...draft, customAccent: event.target.value }); }} /></label>
            <label className="block text-sm">Accent HEX<input className="lifeos-field mt-1 block w-32 font-mono" maxLength={7}
              value={hexInput ?? rawAccent} aria-invalid={hexInput !== undefined && !hexAccent(hexInput)}
              onChange={event => {
                const value = event.target.value;
                setHexInput(value);
                const accent = hexAccent(value);
                if (accent) setDraft({ ...draft, customAccent: accent });
              }} /></label>
            <Button variant="ghost" onClick={() => { setHexInput(undefined); setDraft({ ...draft, accent: "ocean", customAccent: undefined }); }}>Reset accent</Button>
          </div>
          {hexInput !== undefined && !hexAccent(hexInput) && <p className="mt-2 text-sm" role="status">Enter a six-digit HEX color such as #2C8B73.</p>}
          {custom && custom.adjusted && <p className="mt-2 text-sm text-lifeos-text-secondary">Contrast-protected accent in this theme: {custom.value}.</p>}
        </fieldset>
        <details className="rounded-xl border border-lifeos-border bg-lifeos-elevated/50 p-4">
          <summary className="font-semibold">Fine-tune appearance</summary>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            {scene.scene === "photo" && <label className="text-sm">Image fit
              <select className="lifeos-field mt-1 block w-full" value={scene.fit} onChange={event => change({ fit: event.target.value === "contain" ? "contain" : "cover" })}>
                <option value="cover">Cover</option><option value="contain">Contain</option>
              </select></label>}
            {controls.filter(([key]) => key === "dim" || scene.scene === "photo").map(([key, label, min, max]) =>
              <label key={key} className="text-sm">{label} <span className="text-lifeos-muted">{scene[key]}{key === "scale" ? "%" : ""}</span>
                <input className="block w-full accent-lifeos-accent" type="range" aria-label={label} min={min} max={max} value={scene[key]}
                  onChange={event => change({ [key]: event.target.valueAsNumber })} />
              </label>)}
            <label className="text-sm">Density
              <select className="lifeos-field mt-1 block w-full" value={draft.density}
                onChange={event => setDraft({ ...draft, density: event.target.value === "compact" ? "compact" : "comfortable" })}>
                <option value="comfortable">Comfortable</option><option value="compact">Compact</option>
              </select>
            </label>
            <label className="text-sm">Card opacity {draft.opacity}%
              <input className="block w-full accent-lifeos-accent" type="range" aria-label="Card opacity" min={MIN_GLASS_OPACITY} max={100} value={draft.opacity}
                onChange={event => setDraft({ ...draft, opacity: event.target.valueAsNumber })} />
            </label>
            <label className="text-sm">Sidebar opacity {draft.sidebarOpacity}%
              <input className="block w-full accent-lifeos-accent" type="range" aria-label="Sidebar opacity" min={MIN_GLASS_OPACITY} max={100} value={draft.sidebarOpacity}
                onChange={event => setDraft({ ...draft, sidebarOpacity: event.target.valueAsNumber })} />
            </label>
            {([["buttonGlass", "Button glass intensity"], ["surfaceTint", "Surface tint intensity"]] as const).map(([key, label]) =>
              <label key={key} className="text-sm">{label} {draft[key]}%
                <input className="block w-full accent-lifeos-accent" type="range" aria-label={label} min={0} max={100}
                  value={draft[key]} onChange={event => setDraft({ ...draft, [key]: event.target.valueAsNumber })} />
              </label>)}
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.glass}
              onChange={event => setDraft({ ...draft, glass: event.target.checked })} />Glass surfaces</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.motion === "reduced"}
              onChange={event => setDraft({ ...draft, motion: event.target.checked ? "reduced" : "system" })} />Reduce motion</label>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setDraft({ ...draft, glass: true, opacity: 76, sidebarOpacity: 82, buttonGlass: 35, surfaceTint: 30 })}>Soft glass</Button>
            <Button variant="secondary" onClick={() => setDraft({ ...draft, glass: true, opacity: 66, sidebarOpacity: 72, buttonGlass: 65, surfaceTint: 0 })}>Clear glass</Button>
            <Button variant="secondary" onClick={() => setDraft({ ...draft, glass: false, opacity: 100, sidebarOpacity: 100,
              surfaceTint: 0, [palette]: { ...scene, dim: 100, blur: 0 } })}>High readability</Button>
            <Button variant="ghost" onClick={() => { setHexInput(undefined); setDraft(defaultAppearance()); }}>Reset appearance</Button>
          </div>
        </details>
      </fieldset>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button disabled={locked || !appearance.dirty || busy || importing || (hexInput !== undefined && !hexAccent(hexInput))} onClick={appearance.save}>{busy ? "Saving appearance…" : "Save appearance"}</Button>
        {appearance.dirty && <Button variant="secondary" disabled={busy || importing} onClick={() => { setHexInput(undefined); appearance.discard(); }}>Discard preview</Button>}
        {appearance.failed && <Button variant="secondary" disabled={busy || importing} onClick={() => { setHexInput(undefined); appearance.reload(); }}>Reload saved appearance</Button>}
      </div>
      {appearance.dirty && !busy && <p className="mt-2 text-xs text-lifeos-muted">Preview only. Save to keep your changes.</p>}
      {importing ? <p className="mt-2 text-sm" role="status">Preparing your appearance preview…</p> : imageMessage && <p className="mt-2 text-sm" role="alert">{imageMessage}</p>}
      {appearance.message && <p className="mt-2 text-sm" role={appearance.failed ? "alert" : "status"}>{appearance.message}</p>}
      <fieldset className="mt-5 space-y-3 border-t border-lifeos-divider pt-4" disabled={locked || busy || importing}>
        <legend className="text-sm font-semibold">Portable appearance profile</legend>
        <p className="text-sm text-lifeos-text-secondary">Profile files contain appearance settings and your wallpaper images. They are unencrypted and separate from protected workspace backups.</p>
        <Button variant="secondary" onClick={() => void shareAppearance(undefined, true)}>Export appearance profile</Button>
        <label className="block text-sm">Import appearance profile
          <input className="mt-1 block w-full text-sm" type="file" accept=".json,application/json" onChange={event => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            void shareAppearance(file);
          }} />
        </label>
      </fieldset>
      {profileMessage && <p className="mt-2 text-sm" role={profileError ? "alert" : "status"}>{profileMessage}</p>}
    </section>
  </Card>;
}
