import { connectorKey, connectorObject, normalizeWeather, validInformation, type ConnectorRequest, type ExternalInformation } from "./contracts";

export type ConnectorFailure = "limited" | "unavailable" | "invalid" | "timeout";
export type ConnectorResult = { status: "ok"; information: ExternalInformation } |
  { status: ConnectorFailure; retryAfterMs: number };

export const publicInformationEnabled = (import.meta.env?.PERSONAL_RELEASE_CHANNEL ?? "local") === "local";

function resultFor(reply: unknown, request: ConnectorRequest): ConnectorResult {
  if (connectorObject(reply)) {
    if (reply.status === "ok") {
      const payload = request.type === "weather" ? normalizeWeather(reply.payload) : reply.payload;
      if (validInformation(payload) && payload.type === request.type) return { status: "ok", information: payload };
    } else if (reply.status === "limited" || reply.status === "unavailable" || reply.status === "invalid" || reply.status === "timeout") {
      return { status: reply.status, retryAfterMs:
        typeof reply.retryAfterMs === "number" && Number.isFinite(reply.retryAfterMs) ? reply.retryAfterMs : 0 };
    }
  }
  return { status: "invalid", retryAfterMs: 0 };
}

function frameRequest(request: ConnectorRequest, signal: AbortSignal): Promise<ConnectorResult> {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    const frame = document.createElement("iframe");
    frame.hidden = true;
    frame.setAttribute("sandbox", "allow-scripts");
    frame.referrerPolicy = "no-referrer";
    frame.title = "LifeOS public information";
    frame.src = "/personal/connector-frame.html";
    const channel = new MessageChannel();
    const clean = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      channel.port1.close();
      channel.port2.close();
      frame.remove();
    };
    const abort = () => { clean(); reject(signal.reason); };
    const receive = (data: unknown) => { clean(); resolve(resultFor(data, request)); };
    const timer = window.setTimeout(() => receive({ status: "timeout" }), 12_000);
    signal.addEventListener("abort", abort, { once: true });
    channel.port1.onmessage = event => receive(event.data);
    frame.addEventListener("load", () => {
      frame.contentWindow?.postMessage({ version: 1, request }, "*", [channel.port2]);
    }, { once: true });
    document.body.append(frame);
  });
}

type Pending = { users: number; controller: AbortController; result: Promise<ConnectorResult> };
const pending = new Map<string, Pending>();

/** Dedupe for the same source in a workspace window. The frame is removed when its last observer leaves. */
export function requestPublicInformation(owner: string, request: ConnectorRequest, signal: AbortSignal) {
  if (signal.aborted) return Promise.reject<ConnectorResult>(signal.reason);
  if (!publicInformationEnabled) return Promise.resolve<ConnectorResult>({ status: "unavailable", retryAfterMs: 0 });
  const key = owner + "|" + connectorKey(request);
  let entry = pending.get(key);
  if (!entry) {
    const controller = new AbortController();
    entry = { users: 0, controller, result: frameRequest(request, controller.signal) };
    const current = entry;
    pending.set(key, entry);
    const forget = () => { if (pending.get(key) === current) pending.delete(key); };
    void entry.result.then(forget, forget);
  }
  const current = entry;
  current.users++;
  return new Promise<ConnectorResult>((resolve, reject) => {
    const done = () => {
      signal.removeEventListener("abort", abort);
      if (--current.users === 0 && pending.get(key) === current) {
        pending.delete(key);
        current.controller.abort();
      }
    };
    const abort = () => { done(); reject(signal.reason); };
    signal.addEventListener("abort", abort, { once: true });
    void current.result.then(value => {
      if (!signal.aborted) { done(); resolve(value); }
    }, error => { if (!signal.aborted) { done(); reject(error); } });
  });
}
