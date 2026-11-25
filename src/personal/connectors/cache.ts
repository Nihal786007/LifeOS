import type { LocalWorkspaceDatabase } from "../../data/local/localWorkspaceDatabase";
import type { TaskExecutionAuthority } from "../../data/tasks/taskExecutionBoundary";
import { LocalStorageError } from "../../data/local/localStorageError.ts";
import { workspaceKey } from "../../workspace/workspaceIdentity.ts";
import { CONNECTOR_CACHE, DASHBOARD_DATASET, DASHBOARD_ID, isConnected, validDashboardRow, widgetSourceKey,
  type ConnectedWidget } from "../widgets/widgetLayout.ts";
import { connectorObject, policies, retryDelay, validInformation, type ExternalInformation } from "./contracts.ts";
import type { ConnectorFailure, ConnectorResult } from "./transport";

export interface ConnectorSnapshot {
  version: 1;
  owner: string;
  key: string;
  retrievedAt: number;
  nextAllowed: number;
  failures: number;
  ticket: string | null;
  failure: ConnectorFailure | null;
  information: ExternalInformation | null;
}
export const MIN_REQUEST_INTERVAL = 60_000;
const validMs = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value < 8.64e15;
const failures = ["limited", "unavailable", "invalid", "timeout"];

export function connectorCache(db: LocalWorkspaceDatabase, scope: TaskExecutionAuthority, widget: ConnectedWidget) {
  const owner = workspaceKey(db.identity);
  const key = widgetSourceKey(widget);
  const authorize = () => {
    if (db.identity.kind !== "local" || owner !== scope.key) throw new LocalStorageError("authority-mismatch");
    scope.assertCurrent();
  };
  const empty: ConnectorSnapshot = { version: 1, owner, key, retrievedAt: 0, nextAllowed: 0,
    failures: 0, ticket: null, failure: null, information: null };
  const decode = (value: unknown): ConnectorSnapshot => {
    if (value === undefined) return empty;
    if (!connectorObject(value) || value.version !== 1 || value.owner !== owner || value.key !== key ||
        !validMs(value.retrievedAt) || !validMs(value.nextAllowed) || !validMs(value.failures) || value.failures > 6 ||
        !(value.failure === null || (typeof value.failure === "string" && failures.includes(value.failure))) ||
        !(value.ticket === null || (typeof value.ticket === "string" && /^[0-9a-f-]{36}$/.test(value.ticket))) ||
        !(value.information === null || (validInformation(value.information) && value.information.type === widget.type))) {
      throw new LocalStorageError("invalid-record");
    }
    return value as unknown as ConnectorSnapshot;
  };
  function edit<T>(run: (cache: ConnectorSnapshot, active: ConnectedWidget) => { next?: ConnectorSnapshot; result: T }, fallback: T) {
    authorize();
    return db.transaction<T>("readwrite", tx => tx.get(DASHBOARD_DATASET, DASHBOARD_ID, layout => {
      authorize();
      if (!validDashboardRow(layout, owner)) { tx.result(fallback); return; }
      const active = layout.widgets?.find(item => item.id === widget.id);
      if (!active || !isConnected(active) || widgetSourceKey(active) !== key) { tx.result(fallback); return; }
      tx.get(CONNECTOR_CACHE, widget.id, value => {
        authorize();
        const { next, result } = run(decode(value), active);
        if (next) tx.put(CONNECTOR_CACHE, widget.id, next);
        tx.result(result);
      });
    }));
  }
  return {
    async read() {
      authorize();
      const row = await db.transaction<ConnectorSnapshot>("readonly", tx => tx.get(CONNECTOR_CACHE, widget.id, value => {
        authorize();
        // A source switch can occur before React replaces this view.
        tx.result(connectorObject(value) && value.key !== key ? empty : decode(value));
      }));
      authorize(); return row;
    },
    watch(listener: () => void) { authorize(); return db.subscribe(CONNECTOR_CACHE, listener); },
    reserve(now: number, manual: boolean) {
      const ticket = crypto.randomUUID();
      return edit<string | null>((cache, active) => {
        const interval = policies[active.config.interval];
        if (!active.config.enabled || active.hidden || now < cache.nextAllowed ||
            (!manual && (!interval || now < cache.retrievedAt + interval))) return { result: null };
        return { next: { ...cache, ticket, nextAllowed: now + MIN_REQUEST_INTERVAL }, result: ticket };
      }, null);
    },
    finish(ticket: string, result: ConnectorResult, now: number) {
      return edit((cache, active) => {
        if (cache.ticket !== ticket || !active.config.enabled || active.hidden) return { result: false };
        if (result.status === "ok" && validInformation(result.information) && result.information.type === active.type) {
          return { next: { ...cache, ticket: null, retrievedAt: now, failures: 0, failure: null, information: result.information }, result: true };
        }
        const failure = result.status === "ok" ? "invalid" : result.status;
        const count = Math.min(cache.failures + 1, 6);
        const wait = retryDelay(count, result.status === "ok" ? 0 : result.retryAfterMs, failure === "limited");
        return { next: { ...cache, ticket: null, failures: count, failure, nextAllowed: now + wait }, result: false };
      }, false);
    },
    clear() {
      return edit(cache => ({ next: { ...empty, nextAllowed: cache.nextAllowed }, result: true }), false);
    },
  };
}
