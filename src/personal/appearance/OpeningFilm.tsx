import { useEffect, useRef } from "react";
import { openingDuration, type OpeningSequence } from "./opening";
import "./openingFilm.css";

export default function OpeningFilm({ sequence, onFinish }: { sequence: OpeningSequence; onFinish(): void }) {
  const stage = useRef<HTMLElement>(null);
  const finish = useRef(onFinish);
  const dismissFilm = useRef(onFinish);
  useEffect(() => { finish.current = onFinish; }, [onFinish]);
  useEffect(() => {
    const original = document.activeElement;
    const dismiss = () => {
      if (stage.current?.contains(document.activeElement) && original instanceof HTMLElement && original.isConnected &&
          !original.matches(":disabled") && !stage.current.contains(original)) original.focus();
      finish.current();
    };
    dismissFilm.current = dismiss;
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || document.querySelector("dialog[open]")) return;
      dismiss();
    };
    const media = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const reduce = () => { if (media?.matches) dismiss(); };
    const timer = window.setTimeout(dismiss, openingDuration[sequence]);
    window.addEventListener("keydown", key);
    media?.addEventListener("change", reduce);
    return () => {
      window.removeEventListener("keydown", key);
      media?.removeEventListener("change", reduce);
      window.clearTimeout(timer);
    };
  }, [sequence]);
  return <aside ref={stage} className="signature-film" data-signature-film={sequence} aria-label="LifeOS opening"
    onClick={() => dismissFilm.current()}>
    <div className="signature-film-art" aria-hidden="true">
      <div className="signature-film-pulse" />
      <div className="signature-film-orbit" />
      <div className="signature-film-rail signature-film-rail-leading" />
      <div className="signature-film-rail signature-film-rail-trailing" />
      <div className="signature-film-horizon" />
      <div className="signature-film-identity">
        <img src="/personal/icon-192.png" width="96" height="96" alt="" draggable={false} />
        <span>LifeOS</span>
      </div>
    </div>
    <div className="signature-film-purpose">
      <p>Your Personal Operating System</p>
      <p>One step closer to what matters.</p>
    </div>
    <button type="button" className="signature-film-skip" onClick={event => {
      event.stopPropagation();
      dismissFilm.current();
    }}>Skip opening</button>
  </aside>;
}
