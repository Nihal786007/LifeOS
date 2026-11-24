export type LocalStorageErrorCode =
  | "unavailable" | "blocked" | "open-timeout" | "closed" | "version-mismatch"
  | "schema-mismatch" | "invalid-record" | "invalid-transaction"
  | "quota-exceeded" | "constraint" | "aborted" | "transaction-failed" | "revision-conflict" | "authority-mismatch";

const messages: Record<LocalStorageErrorCode, string> = {
  "revision-conflict": "Saved data changed since this snapshot was read. Review the latest saved state before trying again.",
  "authority-mismatch": "This snapshot does not authorize a write to this workspace and domain.",
  unavailable: "Local browser storage is unavailable.",
  blocked: "Local database upgrade is blocked by another connection. Close other LifeOS tabs and retry.",
  "open-timeout": "Local database opening did not finish. No successful save is confirmed.",
  closed: "This local storage connection has retired. Open a new connection to continue.",
  "version-mismatch": "This local database requires a different application version.",
  "schema-mismatch": "Local database metadata or structure is incompatible. Existing data was not replaced.",
  "invalid-record": "A local record is invalid or cannot be stored safely.",
  "invalid-transaction": "Only synchronous IndexedDB request scheduling is supported inside a local transaction.",
  "quota-exceeded": "Local storage quota was exceeded. The transaction was not saved.",
  constraint: "A local record conflicts with an existing record.",
  aborted: "The local transaction was aborted; its changes were not saved.",
  "transaction-failed": "The local transaction failed. No successful save is confirmed.",
};

/** Fixed messages only: never attach personal values or raw exception messages. */
export class LocalStorageError extends Error {
  readonly code: LocalStorageErrorCode;
  constructor(code: LocalStorageErrorCode) {
    super(messages[code]); this.name = "LocalStorageError"; this.code = code;
  }
}

export function storageError(error: unknown, fallback: LocalStorageErrorCode): LocalStorageError {
  if (error instanceof LocalStorageError) return error;
  const name = error && typeof error === "object" && "name" in error ? error.name : undefined;
  switch (name) {
    case "QuotaExceededError": return new LocalStorageError("quota-exceeded");
    case "ConstraintError": return new LocalStorageError("constraint");
    case "VersionError": return new LocalStorageError("version-mismatch");
    case "DataCloneError": return new LocalStorageError("invalid-record");
    case "AbortError": return new LocalStorageError("aborted");
    case "SecurityError": case "NotAllowedError": return new LocalStorageError("unavailable");
    default: return new LocalStorageError(fallback);
  }
}
