/** Personal-only bindings. This entrypoint never initializes cloud services. */
const calendar = { connection: { state: "disconnected" }, readModel: { events: [] } } as const;
const signedOut = { phase: "signed-out", identity: null } as const;
const absent = { phase: "signed-out", ownerUserId: null, services: null, syncStatus: null } as const;
export function useGoogleCalendar() { return calendar; }
export function useAuth() { return signedOut; }
export function useAccountData() { return absent; }
export function createLifeOSPowerSyncDatabase(): never {
  throw new Error("Personal Mode requires an explicitly opened local workspace.");
}
