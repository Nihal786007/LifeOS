export function AtlasSignal({ state = "ready", compact = false }: {
  state?: "ready" | "working" | "available" | "approval" | "confirmed" | "unavailable";
  compact?: boolean;
}) {
  return <span className="signature-atlas-signal" data-atlas-signal={state} data-compact={compact || undefined} aria-hidden="true">
    <span />
  </span>;
}
