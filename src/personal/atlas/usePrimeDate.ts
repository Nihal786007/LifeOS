import { useEffect, useMemo, useState } from "react";
import type { AtlasCanonicalState } from "../../atlas/state/types";

export function usePrimeDate(source: AtlasCanonicalState) {
  const [minute, setMinute] = useState(() => Math.floor(Date.now() / 60_000));
  useEffect(() => {
    const update = () => setMinute(Math.floor(Date.now() / 60_000));
    const timer = window.setInterval(update, 10_000);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  const current = useMemo(() => {
    const time = minute * 60_000;
    return time > Date.parse(source.capturedAt) ? { ...source, capturedAt: new Date(time).toISOString() } : source;
  }, [source, minute]);
  return { current, refresh: () => setMinute(Math.floor(Date.now() / 60_000)) };
}
