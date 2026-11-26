import { useEffect, useState } from "react";
import Button from "../../src/components/ui/Button";
import Card from "../../src/components/ui/Card";
import { hasInstallPrompt, personalRegistration, readOfflineStatus, requestInstallation, watchInstallPrompt, type OfflineStatus } from "./personalInstallation";
import { PERSONAL_VERSION, PERSONAL_RELEASE_NOTES } from "./personalVersion";

export function PersonalInstallationPanel() {
  const [canInstall, setCanInstall] = useState(hasInstallPrompt);
  const [status, setStatus] = useState("Checking offline files…");
  const [waiting, setWaiting] = useState(false);
  const [waitingRelease, setWaitingRelease] = useState<OfflineStatus>();
  const [checking, setChecking] = useState(false);
  const [updateStatus, setUpdateStatus] = useState("");
  const [cachedRelease, setCachedRelease] = useState("");
  const [offline, setOffline] = useState(!navigator.onLine);
  const standalone = window.matchMedia("(display-mode: standalone)").matches;

  useEffect(() => watchInstallPrompt(() => setCanInstall(hasInstallPrompt())), []);
  useEffect(() => {
    const checkConnectivity = () => setOffline(!navigator.onLine);
    window.addEventListener("online", checkConnectivity);
    window.addEventListener("offline", checkConnectivity);
    return () => { window.removeEventListener("online", checkConnectivity); window.removeEventListener("offline", checkConnectivity); };
  }, []);

  useEffect(() => {
    let current = true;
    let registration: ServiceWorkerRegistration | undefined;
    let watched: ServiceWorker | null = null;
    let readSequence = 0;
    async function read() {
      if (!current || !registration) return;
      const sequence = ++readSequence;
      const next = registration.waiting;
      setWaiting(!!next);
      const active = registration.active;
      const [shell, prepared] = await Promise.all([
        active?.state === "activated" ? readOfflineStatus(active) : undefined,
        next ? readOfflineStatus(next) : undefined,
      ]);
      if (!current || sequence !== readSequence || active !== registration.active || next !== registration.waiting) return;
      setCachedRelease(shell?.id ? [shell.version, shell.channel, shell.id.slice(0, 12)].filter(Boolean).join(" · ") : "");
      setWaitingRelease(prepared?.ready ? prepared : undefined);
      if (registration.installing && active) setUpdateStatus("Preparing the new version…");
      else if (registration.waiting) setUpdateStatus("");
      else if (active && watched && watched !== active && watched.state === "redundant") {
        setUpdateStatus("The update could not be prepared. The current version is still available.");
      }
      setStatus(shell?.ready ? "Offline app files are ready." : watched?.state === "redundant"
        ? "LifeOS could not prepare offline files. Keep the launcher open and try again."
        : "Offline files are not ready yet. Keep the launcher open.");
    }
    function watchInstall() {
      watched?.removeEventListener("statechange", read);
      watched = registration?.installing ?? registration?.active ?? null;
      watched?.addEventListener("statechange", read);
      void read();
    }
    void Promise.resolve(personalRegistration()).then(value => {
      if (!current) return;
      if (!value) { setStatus("Offline setup requires the prepared Personal build in a secure browser context."); return; }
      registration = value;
      value.addEventListener("updatefound", watchInstall);
      watchInstall();
    }).catch(() => { if (current) setStatus("Offline setup could not start. Keep the launcher open and try again."); });
    return () => {
      current = false;
      watched?.removeEventListener("statechange", read);
      registration?.removeEventListener("updatefound", watchInstall);
    };
  }, []);

  async function check() {
    setChecking(true);
    setUpdateStatus("");
    try {
      const worker = await personalRegistration();
      if (!worker) { setUpdateStatus("Update checks require the prepared Personal build."); return; }
      await worker.update();
      setWaiting(!!worker.waiting);
      if (worker.installing) setUpdateStatus("Preparing the new version…");
      else if (worker.waiting) setUpdateStatus("");
      else if (worker.active) setUpdateStatus("No compatible update is waiting.");
    } catch {
      setUpdateStatus("Could not check for an update. Keep the launcher open and retry.");
    } finally { setChecking(false); }
  }

  return <Card>
    <h2 className="text-xl font-bold">Installation and updates</h2>
    <p className="mt-1 text-sm text-lifeos-text-secondary">Running version {PERSONAL_VERSION} · {import.meta.env.PERSONAL_RELEASE_CHANNEL ?? "local"}</p>
    {cachedRelease && <p className="mt-1 text-sm text-lifeos-text-secondary">Cached offline release {cachedRelease}</p>}
    {offline && <p role="status" className="mt-2 text-sm text-lifeos-muted">Browser is offline. You can keep working if the app files are ready.</p>}
    <p role="status" className="mt-2 text-sm text-lifeos-text-secondary">{status}</p>
    {standalone ? <p className="mt-2 text-sm">Opened in an app window.</p> : <>
      {canInstall && <Button className="mt-3" onClick={() => void requestInstallation().catch(() => setStatus("Open your browser menu to install LifeOS."))}>Install LifeOS</Button>}
      <p className="mt-2 text-sm">In Chrome or Edge, look for Install in the address bar or browser menu. On iPhone or iPad, use Safari’s Share menu and Add to Home Screen when available.</p>
    </>}
    {waiting && <p className="mt-2 text-sm" role="status">An update is ready. Finish saving, pause or finish Focus, then close every LifeOS tab and app window before reopening.</p>}
    {waiting && waitingRelease?.version && <p className="mt-2 text-sm">Ready to install {waitingRelease.version}
      {waitingRelease.id && ` · ${waitingRelease.id.slice(0, 12)}`}</p>}
    {waiting && !!waitingRelease?.notes?.length && <ul className="mt-2 list-disc pl-5 text-sm">
      {waitingRelease.notes.map(note => <li key={note}>{note}</li>)}
    </ul>}
    <Button className="mt-3" variant="secondary" disabled={checking || offline} onClick={() => void check()}>{checking ? "Checking for updates…" : "Check for update"}</Button>
    {updateStatus && <p className="mt-2 text-sm" role="status">{updateStatus}</p>}
    <details className="mt-3 text-sm text-lifeos-text-secondary"><summary>About this release</summary>
      <ul className="mt-1 list-disc pl-5">{PERSONAL_RELEASE_NOTES.map(note => <li key={note}>{note}</li>)}</ul>
    </details>
  </Card>;
}
