# V1.29 local Focus protocol

Base: d0ba3cd3291934bb8eee3403402dd890f83b324b.

The authenticated hook restores an account-hashed localStorage timer and clears
it after History acknowledges a write. That storage cannot participate in the
local workspace database transaction. The local service uses the existing Focus
session model, completion event format and History-derived XP instead.

```mermaid
stateDiagram-v2
  [*] --> Running: start valid open Task and unused UUID
  Running --> Paused: pause selected revision
  Paused --> Running: resume selected revision
  Running --> Cancelled: retire session + cancellation receipt
  Paused --> Cancelled: retire session + cancellation receipt
  Running --> Completed: explicit confirmed duration
  Paused --> Completed: explicit confirmed duration
  Completed --> Completed: same request returns stored receipt
  Cancelled --> Cancelled: same request returns stored receipt
```

Start validates the current Task in IndexedDB. Every transition checks the
workspace lifetime and the exact session revision. Completing also revalidates
the Task, appends the canonical zero-XP event, increments the History revision,
retires the active session and adds the receipt in one transaction. The Task
stays open. A known abort commits none of these changes. If confirmation is
missing, look up the receipt read-only by session UUID. No replay or fabricated
repair is needed. A receipt remains historical evidence if History is later
deliberately edited. Cancellation does not emit History.

A persisted running or paused status provides no proof of elapsed focus. Wall
timestamps serve lifecycle and display metadata. The local finalization API
requires explicitly user-confirmed milliseconds and labels them as such in
History. Reopening, suspension, timezones and clock changes cannot silently
increase credited time. An inconsistent clock at finalization fails closed.
There is no timer tick writing or finalizing in the background.

Only the explicit local factory creates this service. Its two reserved
collections use versioned records in the existing v3 records store with no
schema bump or existing-row rewrite. Authenticated localStorage is never read,
adopted or cleared by the local service. The local UUID used inside the shared
session model is not an authentication identity. The owner envelope contains the
full workspace key.
