import { useEffect, useState } from "react";
import Button from "../../src/components/ui/Button";
import Card from "../../src/components/ui/Card";
import { hasInstallPrompt, personalRegistration, readOfflineStatus, requestInstallation, watchInstallPrompt } from "./personalInstallation";

export function PersonalInstallationPanel() {
  const [canInstall, setCanInstall] = useState(hasInstallPrompt);
  const [status, setStatus] = useState("Checking offline files…");
  const [waiting, setWaiting] = useState(false);
  const [checking, setChecking] = useState(false);
  const [updateStatus, setUpdateStatus] = useState("");
  const standalone = window.matchMedia("(display-mode: standalone)").matches;

  useEffect(() => watchInstallPrompt(() => setCanInstall(hasInstallPrompt())), []);

  useEffect(() => {
    let current = true;
    let registration: ServiceWorkerRegistration | undefined;
    let watched: ServiceWorker | null = null;
    async function read() {
      if (!current || !registration) return;
      setWaiting(!!registration.waiting);
      const active = registration.active;
      const ready = active?.state === "activated" && await readOfflineStatus(active);
      if (!current || active !== registration.active) return;
      setStatus(ready ? "Offline app files are ready." : watched?.state === "redundant"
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
      const ready = worker.active && await readOfflineStatus(worker.active);
      setStatus(ready ? "Offline app files are ready." : "Offline files are preparing. Keep the launcher open.");
    } catch {
      setUpdateStatus("Could not check for an update. Keep the launcher open and retry.");
    } finally { setChecking(false); }
  }

  return <Card>
    <h2 className="text-xl font-bold">Install and use offline</h2>
    <p role="status" className="mt-2 text-sm text-lifeos-text-secondary">{status}</p>
    {standalone ? <p className="mt-2 text-sm">Opened in an app window.</p> : <>
      {canInstall && <Button className="mt-3" onClick={() => void requestInstallation().catch(() => setStatus("Open your browser menu to install LifeOS."))}>Install LifeOS</Button>}
      <p className="mt-2 text-sm">In Chrome or Edge, look for Install in the address bar or browser menu. On iPhone or iPad, use Safari’s Share menu and Add to Home Screen when available.</p>
    </>}
    {waiting && <p className="mt-2 text-sm" role="status">An update is ready. Finish saving, pause or finish Focus, then close every LifeOS tab and app window before reopening.</p>}
    <Button className="mt-3" variant="secondary" disabled={checking} onClick={() => void check()}>Check for update</Button>
    {updateStatus && <p className="mt-2 text-sm" role="status">{updateStatus}</p>}
  </Card>;
}
