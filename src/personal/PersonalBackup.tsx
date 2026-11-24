import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import { archiveDownload, ARCHIVE_PRIVACY_NOTICE, exportWorkspaceArchive } from "../data/recovery/workspaceArchive";
import { MIN_BACKUP_PASSWORD_LENGTH, protectWorkspaceArchive } from "../data/recovery/protectedWorkspaceArchive";
import { useWorkspace } from "../workspace/workspaceContext";
import type { PersonalWorkspace } from "./personalRegistry";

function download(text: string, name: string) {
  const url = URL.createObjectURL(archiveDownload(text));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function PersonalBackup({ workspace, children }: { workspace: PersonalWorkspace; children?: ReactNode }) {
  const scope = useWorkspace();
  const password = useRef<HTMLInputElement>(null);
  const inFlight = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [plaintext, setPlaintext] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => () => inFlight.current?.abort(), []);

  async function save(protectedBackup: boolean) {
    if (inFlight.current || !scope.isCurrent()) return;
    const secret = password.current?.value ?? "";
    if (protectedBackup && ([...secret].length < MIN_BACKUP_PASSWORD_LENGTH || new TextEncoder().encode(secret).byteLength > 1024)) {
      setResult({ ok: false, message: "Use a password of at least 12 characters and at most 1024 UTF-8 bytes." });
      return;
    }
    const controller = new AbortController();
    inFlight.current = controller;
    if (password.current) password.current.value = "";
    setBusy(true);
    setResult(null);
    try {
      const archive = await exportWorkspaceArchive(workspace.database, scope);
      const text = protectedBackup ? await protectWorkspaceArchive(archive, secret, controller.signal) : archive;
      controller.signal.throwIfAborted();
      scope.assertCurrent();
      download(text, protectedBackup ? "lifeos-workspace.lifeos" : "lifeos-workspace.json");
      setResult({ ok: true, message: "Backup download started." });
    } catch {
      if (!controller.signal.aborted && scope.isCurrent()) setResult({ ok: false, message: "Backup was not downloaded." });
    } finally {
      inFlight.current = null;
      if (!controller.signal.aborted && scope.isCurrent()) setBusy(false);
    }
  }

  return <Card>
    <h2 className="text-xl font-bold">Workspace backups</h2>
    <p className="mt-2 text-sm text-lifeos-text-secondary">LifeOS cannot recover a forgotten backup password.</p>
    <p className="mt-1 text-sm text-lifeos-text-secondary">The protected file is encrypted. Your active device workspace uses browser storage.</p>
    <p className="mt-1 text-sm text-lifeos-text-secondary">Saved dashboard widgets and their images travel with the workspace. Wallpaper stays in this browser.</p>
    <form className="mt-4 space-y-3" onSubmit={event => { event.preventDefault(); void save(true); }}>
      <label className="block">Backup password<input ref={password} type="password" autoComplete="new-password" required
        maxLength={1024} className="lifeos-input mt-1 block w-full" /></label>
      <Button type="submit" disabled={busy}>{busy ? "Preparing backup…" : "Download protected backup"}</Button>
    </form>
    <details className="mt-4 space-y-3">
      <summary className="cursor-pointer">Unencrypted export</summary>
      <label className="flex gap-2"><input type="checkbox" checked={plaintext} onChange={event => setPlaintext(event.target.checked)} />
        {ARCHIVE_PRIVACY_NOTICE}</label>
      <Button variant="secondary" disabled={!plaintext || busy} onClick={() => void save(false)}>Download unencrypted archive</Button>
    </details>
    {result && <p className="mt-3" role={result.ok ? "status" : "alert"}>{result.message}</p>}
    {children}
  </Card>;
}
