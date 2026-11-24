interface InstallPrompt extends Event {
  prompt(): Promise<{ outcome: "accepted" | "dismissed" }>;
}

let registration: Promise<ServiceWorkerRegistration> | undefined;
let installPrompt: InstallPrompt | undefined;
const events = new EventTarget();

// Register only the built Personal entrypoint at its reserved path.
export function personalRegistration() {
  if (!import.meta.env.PROD || window.location.pathname !== "/personal/" ||
      !window.isSecureContext || !navigator.serviceWorker) return undefined;
  registration ??= navigator.serviceWorker.register("/personal/service-worker.js", {
    scope: "/personal/",
    updateViaCache: "none",
  }).catch(error => {
    registration = undefined;
    throw error;
  });
  return registration;
}

export function enablePersonalInstallation() {
  window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault();
    installPrompt = event as InstallPrompt;
    events.dispatchEvent(new Event("change"));
  });
  window.addEventListener("appinstalled", () => {
    installPrompt = undefined;
    events.dispatchEvent(new Event("change"));
  });
  void personalRegistration()?.catch(() => undefined);
}

export function watchInstallPrompt(change: () => void) {
  events.addEventListener("change", change);
  return () => events.removeEventListener("change", change);
}

export const hasInstallPrompt = () => !!installPrompt;

export async function requestInstallation() {
  const prompt = installPrompt;
  installPrompt = undefined;
  events.dispatchEvent(new Event("change"));
  if (!prompt) return;
  // The browser owns the confirmation; an accepted prompt alone is not proof.
  await prompt.prompt();
}

export function readOfflineStatus(worker: ServiceWorker) {
  return new Promise<{ ready: boolean; version?: string; id?: string }>(resolve => {
    const { port1, port2 } = new MessageChannel();
    const finish = (value: { ready: boolean; version?: string; id?: string }) => {
      window.clearTimeout(timeout);
      port1.close();
      resolve(value);
    };
    const timeout = window.setTimeout(() => finish({ ready: false }), 2500);
    port1.onmessage = event => finish({
      ready: event.data?.ready === true,
      version: typeof event.data?.version === "string" && /^\d+\.\d+[a-zA-Z0-9.-]{0,30}$/.test(event.data.version) ? event.data.version : undefined,
      id: typeof event.data?.id === "string" && /^[a-f0-9]{64}$/.test(event.data.id) ? event.data.id : undefined,
    });
    try { worker.postMessage("lifeos-shell-status", [port2]); }
    catch { finish({ ready: false }); }
  });
}
