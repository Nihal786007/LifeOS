# LifeOS Universal workspace archive, format 1

The internal export reads the allowlisted collections from one IndexedDB
readonly transaction, including their owner envelopes, row keys and ordering.
The export represents committed storage as of that transaction. Pending or
optimistic provider state is outside the snapshot. There is no scan of
localStorage, sessionStorage, unrelated databases or the cloud.

| Category | Coverage |
| --- | --- |
| Tasks and Planning | Tasks, Life Goals, Monthly Outcomes and Weekly Focuses, with stable IDs and validated links |
| Habits | Definitions, completions and exact calendar dates |
| History and XP | Canonical ordered History with physical occurrence keys. XP is derived from events |
| Captures | Text, timestamps, exact IDs, sort order and supported JSON extras |
| Profile | Name, occupation, timezone, profile theme and ATLAS personality. Legacy level and XP are omitted |
| ATLAS and notifications | Workspace ATLAS Memory, notification preferences, read and dismissed IDs |
| Focus | Active or paused workspace session and terminal receipts. Authenticated timers remain separate |
| Operational evidence | Workspace UUID, schema, four revisions, and Task, parent and Focus receipts |
| Device preferences | Global appearance and old monthly tracker state have no isolated workspace owner. They are excluded. Reality Mirror allocation is authenticated browser state |
| Other surfaces | Decisions and Reviews derive their output from canonical data and transient drafts. Achievements use legacy browser state outside this composition. Browser journal entries, cloud Calendar, cloud account settings and hosted AI are excluded |

The archive names the format, application release and source schema, records
creation time, and supplies counts by dataset. SHA-256 covers canonical UTF-8
JSON with lexically sorted object keys and unchanged array order. It detects
accidental corruption. It provides neither authentication nor encryption.
Optional undefined properties are omitted. Non-JSON values are rejected to
avoid lossy conversion. The limits are 16 MiB, 50,000 records, and depth 24.
Physical History keys and array order are preserved even when historical
canonical execution IDs repeat.

The archive may contain sensitive notes and Memory. The internal download
entrypoint should display a plaintext warning before exporting. The archive
only reads the allowed collections and rejects recognized credential fields
and token formats. It cannot identify arbitrary secrets pasted into prose.
An optional protected archive should use authenticated platform encryption
such as AES-GCM with a reviewed password or independently held key. Protected
archives and key custody remain release work.
