import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { workspaceKey } from "../../workspace/workspaceIdentity";
import type { PersonalWorkspace } from "../personalRegistry";
import { usePersonalAppearance } from "./appearanceContext";
import { claimFirstOpening } from "./appearanceStorage";
import { chooseOpening, type OpeningSequence } from "./opening";

const Film = lazy(() => import("./OpeningFilm"));
export function PersonalOpening({ ready, workspace }: { ready: boolean; workspace: PersonalWorkspace | null }) {
  const appearance = usePersonalAppearance();
  const choice = appearance?.draft.opening ?? "off";
  const reduced = appearance?.draft.motion === "reduced";
  const available = Boolean(appearance && !appearance.locked);
  const request = appearance?.openingRequest ?? 0;
  const tried = useRef(false), interacted = useRef(false), replayed = useRef(0);
  const [film, setFilm] = useState<{ sequence: OpeningSequence; request: number; workspace: PersonalWorkspace | null }>();
  useEffect(() => {
    const interrupt = (event: Event) => {
      if (event.target instanceof Element && event.target.closest("[data-signature-film]")) return;
      // Tab can reach Skip. If focus lands in the application, reveal that
      // control at once rather than letting the stage cover its focus ring.
      if (event instanceof KeyboardEvent && (event.key === "Tab" || event.key === "Escape")) return;
      interacted.current = true;
      setFilm(undefined);
    };
    window.addEventListener("pointerdown", interrupt, true);
    window.addEventListener("click", interrupt, true);
    window.addEventListener("keydown", interrupt, true);
    window.addEventListener("focusin", interrupt, true);
    return () => {
      window.removeEventListener("pointerdown", interrupt, true);
      window.removeEventListener("click", interrupt, true);
      window.removeEventListener("keydown", interrupt, true);
      window.removeEventListener("focusin", interrupt, true);
    };
  }, []);
  useEffect(() => {
    if (!ready || !available || (tried.current && replayed.current === request)) return;
    const replay = request > replayed.current;
    const quiet = reduced || !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (!replay && (interacted.current || !chooseOpening(choice, false, quiet))) {
      tried.current = true;
      return;
    }
    let live = true;
    let frame = 0, nextFrame = 0, beginTimer = 0, observerTimeout = 0;
    let observer: MutationObserver | undefined;
    const begin = () => {
      replayed.current = request;
      tried.current = true;
      if (!replay && interacted.current) return;
      const reduceAtPlayback = reduced || !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      if (!replay && !chooseOpening(choice, false, reduceAtPlayback)) return;
      void (async () => {
        if (workspace && await workspace.focus.read({ key: workspaceKey(workspace.database.identity), assertCurrent() {
          if (!live) throw Error("Opening workspace changed.");
        } })) return;
        if (!live || (!replay && interacted.current) || document.querySelector("dialog[open]")) return;
        const first = !replay && choice === "automatic" ? await claimFirstOpening(indexedDB) : false;
        const sequence = chooseOpening(choice, first, reduceAtPlayback, replay);
        if (live && sequence && !document.querySelector("dialog[open]") && (replay || !interacted.current)) {
          setFilm({ sequence, request, workspace });
        }
      })().catch(() => { /* A busy or unavailable workspace is left fully visible. */ });
    };
    const afterPaint = () => {
      // Establish the Dashboard's real lazy entry point before any decoration
      // can compete for startup resources. Replay works from Settings.
      if (workspace && !replay && !document.getElementById("nexus-edit-dashboard")) return;
      observer?.disconnect();
      window.clearTimeout(observerTimeout);
      frame = requestAnimationFrame(() => {
        nextFrame = requestAnimationFrame(() => { beginTimer = window.setTimeout(begin, 40); });
      });
    };
    if (workspace && !replay && !document.getElementById("nexus-edit-dashboard")) {
      observer = new MutationObserver(afterPaint);
      observer.observe(document.body, { childList: true, subtree: true });
      observerTimeout = window.setTimeout(() => { observer?.disconnect(); tried.current = true; }, 3000);
    } else afterPaint();
    return () => {
      live = false;
      observer?.disconnect();
      window.clearTimeout(observerTimeout);
      window.clearTimeout(beginTimer);
      cancelAnimationFrame(frame);
      cancelAnimationFrame(nextFrame);
    };
  }, [ready, available, workspace, choice, reduced, request]);
  // Workspace transitions remove presentation immediately. Normal route
  // navigation never remounts the opening controller.
  if (!ready || !available || !film || film.workspace !== workspace) return null;
  return <Suspense fallback={null}>
    <Film key={film.request} sequence={film.sequence} onFinish={() => setFilm(undefined)} />
  </Suspense>;
}
