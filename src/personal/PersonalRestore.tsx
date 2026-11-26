import { useLayoutEffect, useRef, useState } from "react";
import Button from "../components/ui/Button";
import { MAX_ARCHIVE_BYTES, parseWorkspaceArchive } from "../data/recovery/workspaceArchive";
import { MAX_PROTECTED_ARCHIVE_BYTES, unlockWorkspaceArchive } from "../data/recovery/protectedWorkspaceArchive";
import { LocalStorageError } from "../data/local/localStorageError";
import { readRestoreFile } from "../data/recovery/readRestoreFile";
import type { PersonalRegistry, Selection, VerifiedCandidate } from "./personalRegistry";
import type { PersonalSwitchControls } from "./PersonalStartup";

export function PersonalRestore({ registry, selection, controls }: {
  registry: PersonalRegistry; selection: Selection; controls: PersonalSwitchControls;
}) {
  const [mode, setMode] = useState<"protected" | "plain">("protected");
  const [candidate, setCandidate] = useState<VerifiedCandidate | null>(null);
  const [returnConfirm, setReturnConfirm] = useState(false);
  const [phase, setPhase] = useState<"idle" | "inspecting" | "switching">("idle");
  const [cancelled, setCancelled] = useState(false);
  const busy = phase !== "idle";
  const [error, setError] = useState<string | null>(null);
  const password = useRef<HTMLInputElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const operation = useRef<AbortController | null>(null);
  const switching = useRef(false);
  useLayoutEffect(() => () => operation.current?.abort(), []);

  function retireInspection(clearFile: boolean) {
    if (switching.current) return;
    const previous = operation.current;
    operation.current = null;
    previous?.abort();
    if (clearFile && input.current) input.current.value = "";
    if (password.current) password.current.value = "";
    setPhase("idle");
    setCandidate(null);
    setError(null);
    setCancelled(clearFile);
  }

  async function inspect() {
    const file = input.current?.files?.[0];
    if (!file || operation.current) return;
    setError(null);
    setCandidate(null);
    setCancelled(false);
    const controller = new AbortController();
    operation.current = controller;
    const secret = password.current?.value ?? "";
    if (password.current) password.current.value = "";
    setPhase("inspecting");
    let failure = "The selected backup file could not be read. Select the downloaded file again.";
    try {
      if (file.size > (mode === "protected" ? MAX_PROTECTED_ARCHIVE_BYTES : MAX_ARCHIVE_BYTES)) {
        setError("The selected backup exceeds the supported file size.");
        return;
      }
      const text = await readRestoreFile(file, controller.signal);
      controller.signal.throwIfAborted();
      failure = mode === "protected"
        ? "Could not verify this protected backup. Check the password and select a complete, supported backup file."
        : "Could not verify this unencrypted archive. Select a complete, supported backup file.";
      const archive = mode === "protected" ? await unlockWorkspaceArchive(text, secret, controller.signal) : text;
      if (mode === "plain") await parseWorkspaceArchive(archive);
      controller.signal.throwIfAborted();
      failure = "The backup passed verification, but the restored workspace could not be prepared. Your current workspace remains selected.";
      const verified = await registry.prepareRestore(archive, selection, controller.signal);
      if (!controller.signal.aborted) setCandidate(verified);
    } catch (cause) {
      if (!controller.signal.aborted) {
        if (failure.startsWith("The selected backup file") && input.current) input.current.value = "";
        setError(cause instanceof LocalStorageError && cause.code === "revision-conflict"
          ? "The selected workspace changed. Reopen Settings and inspect the backup again." : failure);
      }
    } finally {
      if (operation.current === controller) {
        operation.current = null;
        if (!controller.signal.aborted) setPhase("idle");
      }
    }
  }

  async function switchTo(next: () => Promise<void>) {
    if (operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    switching.current = true;
    setPhase("switching");
    setCancelled(false);
    setError(null);
    try { await next(); }
    catch {
      if (!controller.signal.aborted) setError("Could not switch workspaces. Reopen the current workspace and review saved changes.");
    } finally {
      operation.current = null;
      switching.current = false;
      if (!controller.signal.aborted) setPhase("idle");
    }
  }

  return <section className="mt-5 space-y-3 border-t border-lifeos-divider pt-4">
    <h2 className="text-lg font-bold">Restore a backup</h2>
    <p className="text-sm text-lifeos-text-secondary">LifeOS restores into a separate workspace. You choose whether to open it.</p>
    <form className="space-y-3" onSubmit={event => { event.preventDefault(); void inspect(); }}>
      <label className="block">Backup type<select className="lifeos-input mt-1 block w-full" value={mode} disabled={busy}
        onChange={event => { setMode(event.target.value === "plain" ? "plain" : "protected"); retireInspection(false); }}>
        <option value="protected">Protected backup</option><option value="plain">Unencrypted archive</option>
      </select></label>
      <label className="block">Backup file<input ref={input} type="file" accept=".lifeos,.json,application/json"
        className="mt-1 block w-full text-sm" required disabled={phase === "switching"} onChange={() => retireInspection(false)} /></label>
      {mode === "protected" && <label className="block">Restore password<input type="password" ref={password}
        autoComplete="off" className="lifeos-input mt-1 block w-full" maxLength={1024} required disabled={busy} /></label>}
      <Button type="submit" disabled={busy}>Inspect backup</Button>
      {phase === "inspecting" && <Button type="button" variant="secondary" onClick={() => retireInspection(true)}>Cancel inspection</Button>}
    </form>
    {phase === "inspecting" && <p role="status">Checking the selected backup…</p>}
    {phase === "switching" && <p role="status">Opening workspace…</p>}
    {cancelled && <p role="status">Inspection cancelled. Select a backup to try again.</p>}
    {error && <p role="alert">{error}</p>}
    {candidate && <div className="space-y-2 rounded-xl border border-lifeos-border p-4">
      <p role="status" className="font-semibold">Restored workspace verified</p>
      <p>{candidate.inventory.tasks} tasks · {candidate.inventory["life-goals"]} goals · {candidate.inventory.captures} captures</p>
      {candidate.inventory["dashboard-layout"] === 1 && <p className="text-sm">The backup includes a saved dashboard arrangement.</p>}
      {selection.active && <p className="text-sm">Your current workspace will remain saved. You can return to it.</p>}
      <Button disabled={busy} onClick={() => void switchTo(() => controls.activate(candidate))}>Open restored workspace</Button>
    </div>}
    {selection.previous && (returnConfirm
      ? <div className="flex flex-wrap gap-2"><Button disabled={busy} onClick={() => void switchTo(controls.previous)}>Confirm return</Button>
          <Button variant="secondary" disabled={busy} onClick={() => setReturnConfirm(false)}>Cancel</Button></div>
      : <Button variant="secondary" disabled={busy} onClick={() => setReturnConfirm(true)}>Return to previous workspace</Button>)}
  </section>;
}
