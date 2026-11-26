import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useTheme } from "../../theme/themeContext";
import { AppearanceContext } from "./appearanceContext";
import { accentColors, background, defaultAppearance, normalizeAppearance, readableAccent, scrimOpacity } from "./appearancePreferences";
import { readOrSaveAppearance, type AppearanceSnapshot } from "./appearanceStorage";

export function PersonalAppearanceProvider({ children }: { children: ReactNode }) {
  const { resolvedTheme } = useTheme();
  const [saved, setSaved] = useState<AppearanceSnapshot>();
  const [draft, changeDraft] = useState(defaultAppearance);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [attempt, retry] = useState(0);
  const [openingRequest, requestOpening] = useState(0);
  const operation = useRef(false);
  const picture = useRef<HTMLImageElement>(null);
  const active = draft[resolvedTheme];
  const photo = active.scene === "photo" ? active.photo : undefined;

  useEffect(() => {
    let live = true;
    void Promise.resolve().then(() => readOrSaveAppearance(indexedDB)).then(value => {
      if (!live) return;
      setSaved(value); changeDraft(value.settings); setMessage(""); setFailed(false);
    }).catch(() => {
      if (live) { setMessage("Appearance storage is unavailable. Your workspace is separate."); setFailed(true); }
    });
    return () => { live = false; };
  }, [attempt]);

  useLayoutEffect(() => {
    const img = picture.current;
    if (!img || !photo) return;
    const url = URL.createObjectURL(photo);
    img.src = url;
    return () => { img.removeAttribute("src"); URL.revokeObjectURL(url); };
  }, [photo]);

  async function persist() {
    if (!saved || operation.current) return;
    operation.current = true;
    setBusy(true); setMessage(""); setFailed(false);
    try {
      const result = await readOrSaveAppearance(indexedDB, { revision: saved.revision, settings: draft });
      setSaved(result); changeDraft(result.settings); setMessage("Appearance saved on this browser.");
    } catch {
      setFailed(true);
      setMessage("Appearance was not saved. Storage may be full or another window changed it. Reload saved appearance before retrying.");
    } finally { setBusy(false); operation.current = false; }
  }

  const custom = draft.customAccent ? readableAccent(draft.customAccent, resolvedTheme) : undefined;
  const accent = custom?.value ?? accentColors[resolvedTheme][draft.accent];
  const style = { "--lifeos-accent": accent, "--lifeos-focus": accent, "--aurora-opacity": draft.opacity + "%",
    "--lifeos-accent-foreground": custom?.foreground, "--aurora-sidebar-opacity": draft.sidebarOpacity + "%",
    "--aurora-glass-light": draft.buttonGlass + "%", "--aurora-tint": draft.surfaceTint * .07 + "%",
  } as CSSProperties;
  const position = `${active.x}% ${active.y}%`;
  return <AppearanceContext.Provider value={{
    draft, setDraft: value => { if (!operation.current) { changeDraft(normalizeAppearance(value)); setMessage(""); setFailed(false); } },
    dirty: !!saved && saved.settings !== draft, locked: !saved, busy, message, failed,
    openingRequest, replayOpening: () => requestOpening(value => value + 1),
    discard: () => { if (saved && !operation.current) { changeDraft(saved.settings); setMessage(""); setFailed(false); } },
    reload: () => { if (!operation.current) { setSaved(undefined); retry(value => value + 1); } },
    save: () => void persist(),
  }}>
    <div className="aurora-root" data-density={draft.density} data-motion={draft.motion}
      data-glass={draft.glass ? "on" : "off"} data-scene={active.scene} data-custom-accent={custom ? "" : undefined} style={style}>
      <div className="aurora-wallpaper" aria-hidden="true" style={{ background: background(active, resolvedTheme) }}>
        {photo && <img ref={picture} alt="" draggable={false} style={{ objectFit: active.fit,
          objectPosition: position, transformOrigin: position, transform: `scale(${active.scale / 100})`,
          filter: `blur(${active.blur}px) brightness(${active.brightness}%)` }} />}
        <div className="aurora-scrim" style={{ opacity: scrimOpacity(active, resolvedTheme, draft.glass) }} />
      </div>
      <div className="aurora-content">{children}</div>
    </div>
  </AppearanceContext.Provider>;
}
