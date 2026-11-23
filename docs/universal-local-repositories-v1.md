# Universal local repositories V1 — internal engineering checkpoint

Base: Goal 2A, `7b6682e6df9d83e4e7e4119a3df7806d0a01881e`.
Explicitly injected storage only. No public local route, personal-data migration,
authentication bypass, backend connection, or production startup change.

## Coverage and canonical authority

| Existing port | Local implementation | Native collections / semantics |
| --- | --- | --- |
| AsyncTaskRepository | IndexedDBTaskRepository | tasks; replace snapshot, current read, persistence barrier |
| AsyncPlanningRepository | IndexedDBPlanningRepository | life-goals, monthly-outcomes, weekly-focuses; atomic planning snapshot |
| AsyncHabitRepository | IndexedDBHabitRepository | habit-definitions, habit-completions; atomic habit snapshot |
| AsyncExecutionHistoryRepository | IndexedDBExecutionHistoryRepository | execution-history; prepend occurrences, replace, remove all occurrences of exact canonical ID, clear |
| AsyncProfileRepository | IndexedDBProfileRepository | profiles; nullable initial singleton, replacement |
| AsyncAtlasMemoryRepository | IndexedDBAtlasMemoryRepository | atlas-memory; existing strict Memory validator, synchronous cache API plus persistence status |
| AsyncNotificationStateRepository | IndexedDBNotificationStateRepository | notification-state; canonical defaults, synchronous cache API plus persistence status |
| AsyncCaptureRepository | Existing IndexedDBCaptureRepository | captures; newest insertion first, unique canonical ID, exact deletion |

`createLocalDataServices` owns the database and all eight ports; initialize before
mounting consumers and close after their unmount. Disposal retires observers and
queued undispatched work. Already dispatched transactions may finish for their
original workspace. Returned records and incoming writes are detached copies.
Authenticated data services, AuthDataBoundary and normal AppProviders are unchanged.

Goal/Monthly/Weekly, Habit and Task validators preserve actual canonical types,
optional standalone relationships, identifiers, timestamp strings and list order.
Parents are resolved within the same workspace. Mutation engines remain responsible
for coordinated detachment/deletion: repositories do not invent cascading deletes.
History retains repeated numeric execution IDs as separate physical occurrences,
matching the existing port; remove(id) removes all matching occurrences. There is
no additional update API or retention bypass. Focus evidence remains History
metadata. XP remains derived from History, never the legacy profile XP field.

## Schema and durability

Version 2 retains the stable per-local-UUID database name and two stores:
metadata (key), records (collection + id). Records are per entity, not one opaque
domain JSON blob. Collection and domain-order indexes serve scoped lookups/order
inspection. Non-Capture envelopes include version, frozen workspace owner, order,
and validated canonical record. Existing v1 Capture envelopes remain byte-for-byte
unchanged. Upgrade checks prior owner/version and key paths inside the versionchange
transaction; failure aborts the new index and metadata update. No automatic reset.

Promise writes resolve on native transaction completion, not request success.
Scope barriers retain queued write errors until an explicit successful write.
Memory/notification save remains void and optimistic because their existing ports
require it: load() is not proof of persistence. Inspect getPersistenceState() and
await the bundle settle() barrier. Promise-based Capture callers must await each
insert/delete; settle() covers queued writes of the other seven ports, not arbitrary
unawaited Capture calls. No cloud synchronization assurance is returned.

Planning and Habits each use one multi-collection transaction. Task, Planning and
History commits are independent. No cross-domain crash atomicity, multi-tab lost
snapshot-update protection, storage eviction protection, OS fsync, or cross-device
exactly-once guarantee is claimed. Goal 3 must address orchestration/recovery.
Local identity tags separate workspace access; they do not encrypt against a
hostile same-origin script or confer cloud authorization.

## Verification scope

31 new contract tests plus the existing 61 storage tests use private fake-indexeddb
factories. Coverage includes eight ports, references/standalone records, invalid
and foreign-owned envelopes, duplicate identity semantics, reopen, Focus metadata,
abort after request success, quota rollback, void-save errors, close/dispose,
v1 Capture preservation, rejected-upgrade rollback and zero fetch calls. CI baseline
is 1,074 (1,043 + 31), retaining existing security gates and branch filters.

Stage B executed results: 1,074/1,074 deterministic; 27/27 demo; 29/29 theme;
10/10 scanner; application/test/demo TypeScript; full ESLint (zero warnings);
both native Deno entrypoints; normal/demo builds; source and bundle security,
demo isolation and whitespace checks passed. Existing large-chunk build warnings
remain. CI changed only its descriptive count and exact count assertions; no
trigger, permission, pinned action or job changed. Actionlint was unavailable
in this local environment; hosted CI was not run.

Not certified: physical browser/device persistence, browser eviction, real tabs,
iOS/Android, backups/restores, public local mode, or live services. Other settings
outside these ports (appearance, transient Focus timer/session controls, Calendar
approval state, authentication/session storage) are not migrated by this factory.
