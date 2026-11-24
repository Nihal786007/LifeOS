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

## Candidate restoration

Treat every file as untrusted. Validation checks supported versions, bounded
size and depth, counts, unique physical keys, canonical relationships, owner
envelopes and relevant timestamps. A valid checksum cannot override those rules.
Imported notes are ordinary text.

Restore allocates a fresh local UUID and refuses an occupied database. It writes
all candidate records and the new revision baseline in one transaction, closes
the connection and reopens through the eight canonical ports. It compares the
reopened snapshot to the proposed rows before returning the candidate identity.
There is no automatic activation, merge or replacement. An abort can leave an
empty, unpublished database. A failure after commit can leave an unreturned
candidate, but cannot alter the source workspace.

Owner envelopes are remapped. Canonical data IDs and order stay intact. The
active Focus session keeps its session ID and is remapped to the candidate at
revision zero. The four domain revisions start at one to fence old and
unversioned writes. Imported receipts remain evidence in the export file.
They are excluded from the live candidate so an old command cannot be
acknowledged against restored state. Canonical History preserves the actual
recorded completions and XP. Profile compatibility fields start at level one
and zero XP because they are legacy fields.

This format does not recover records already missing from the source, including
the previously documented lost Capture. It protects the supported snapshot that
was actually exported.
