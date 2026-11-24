# V1.28 common-writer audit and bounded revision contract

Base: `cbc8e179cd7b10ea36a7a936ba9bd44b5d142888`.

## Stage A — PASS

Actual sources show no durable revision/CAS check in local snapshot replacement.
Realm-local queues, callback generations and optimistic expected-snapshot filters
do not detect competing committed database writes. V1.27 Task execution reads
fresh data atomically, but subsequent stale Task/Planning/History snapshots can
erase it. This is a demonstrated architectural failure window, not evidence of
an incident in personal data.

| Writer / source | Classification | Authority / ordering | Revision and overwrite risk | Lifetime / failure |
| --- | --- | --- | --- | --- |
| PlanningExecutionContext → LocalTaskExecution | Atomic trusted operation | Fresh native Tasks/Planning/History → existing Service/Kernel → rows + receipt in one transaction | No revisions in base; later snapshots can overwrite commit | WorkspaceLifetime checked before/inside dispatch; unknown blocks replay |
| TaskContext → TaskRepository.replace | Snapshot replacement | Optimistic Tasks then independent native replacement | Stale array can erase completed Task/new Tasks | Mounted/version guards protect callbacks, not persisted concurrency; async errors |
| PlanningStateContext → PlanningRepository.replace | Snapshot replacement | Optimistic Goal/Month/Week snapshot, then one Planning transaction | Can erase automatic transitions or newer planning | Existing filters may delay committed reads; no CAS |
| ExecutionHistoryService save/append/remove/clear | Snapshot replacement / independent write | Optimistic ledger; replace whole collection, append/prepend, remove all matching numeric IDs | Replace/clear can erase awards; append decisions can use stale XP history | Repository generation fences; pending errors are not a revision proof |
| Explicit parent operations → ExecutionCoordinator | Derived-state recalculation + independent writes | Existing Kernel generates transitions/XP then separate History/Planning/Task persistence | No multi-domain atomicity; stale input may yield partial success | Keep outside atomic guarantee pending Stage C decision |
| HabitExecutionContext / HabitContext | Independent write / snapshot replacement | Habit engine → Habit snapshot and separate History append | Habit collection can lose concurrent edits; History decision requires fencing | Scope/mounted guards; cross-domain crash window remains |
| Focus useFocusSession / focusAudit | Unsupported cross-storage pathway | Auth-scoped localStorage timer → confirmed History append → localStorage cleanup | Separate storage engines cannot share an IndexedDB transaction; session lookup only realm-local | No local workspace session port; wall-clock and suspension uncertainty |
| AppContext / CaptureRepository | Independent point writes | Optimistic cache → unique insert / exact ID delete transaction | No collection replacement; conflicting insert rejects; deletion retains existing exact-ID semantics | Scope checks; Promise errors; no full-snapshot overwrite |
| AppContext profile / Settings | Snapshot replacement | Profile singleton replace; legacy profile XP is not canonical XP | Concurrent profile edits may conflict silently; cannot overwrite Task/Planning/History | Scope/mounted callbacks; independent domain excluded here |
| AtlasMemoryStore | Snapshot replacement | Synchronous cache save → async Memory transaction | Concurrent Memory edits not fenced in base | Error status/flush; independent domain excluded here |
| Notification provider | Snapshot replacement / local preference | Synchronous cache → notification state save | Concurrent notification preferences can conflict | Status/flush; no canonical Task/XP authority |
| Theme / Achievement / legacy localStorage adapters | Local-only preference / legacy pathway | localStorage writes and legacy fallback repositories | Not participants in injected IndexedDB unit; not made transactional by it | Preserve defaults; no personal-data migration |
| Authenticated DataServices / PowerSync / cloud | External/cloud-only pathway | Existing authenticated repositories, RLS/sync lifecycle | Not governed by local revision metadata | Keep actual implementations and default behavior unchanged |
| Native database transaction API | Internal low-level authority | Synchronous native requests, commit/abort | Raw same-origin writes can bypass application invariants | Not an untrusted tool; no protection against hostile same-origin scripts |
| Hydration / subscriptions / background callbacks | Read + derived recalculation | Native read → cloned snapshot → React/service cache | Updating a repository-wide "last revision" could falsely authorize old snapshots | Authority must belong to the actual snapshot consumed, not the latest background read |

## Chosen bounded Stage B design

One shared owner/domain/revision contract for Tasks, Planning and History: the
three snapshot domains that can overwrite V1.27's authoritative result. Versioned
reads bind an immutable authority to the returned snapshot through a WeakMap.
Providers use the authority of their captured base snapshot, never a mutable
repository-wide revision. HistoryService tracks the revision of the ledger it
actually accepted for append calculations. Full service replacements and destructive
removals require their own explicit authority; they cannot borrow the service's
latest revision. Authenticated ports expose no local capability.

Expected revision comparison, increment and data mutation share one native
transaction. V1.27 execution increments all three domain revisions in its existing
transaction. No new execution/XP engine. No automatic retry. Conflicts restore
read-only committed state and remain visible as errors, not successful optimism.

Legacy unversioned snapshot replacement has a fixed expected revision of zero;
it can bootstrap only an untouched domain and cannot learn newer authority from
background reads. Subsequent writes require explicit snapshot authority. Independent
new-record History appends remain fresh native commands; app/service-generated
History writes carry the ledger's expected revision to fence stale calculations.
History replacement, clear and removal without authority use the same fixed
bootstrap expectation. Removal preserves the existing all-occurrences exact-ID
semantics only after its expected revision is accepted.

Schema v3 non-destructively adds three owner-bound revision records and retains
existing canonical rows, ordering and receipts. Upgrade checks prior metadata and
indexes before changing them; failure aborts the upgrade. Cross-domain parent and
Habit orchestration remain outside atomicity. Independent Profile, Memory and
notification snapshots are explicitly outside this first revision guarantee.
New empty databases start at revision zero. Existing v1/v2 databases start at
revision one, including empty domains: migration must not let an unversioned
caller treat retained pre-upgrade records as untouched bootstrap data.

Focus is a separate Stage C architecture gate: its current Auth-only hook and
localStorage timer are not an IndexedDB canonical session repository. Do not move
or reinterpret active timers without an explicit migration/reconciliation design.

## Stage B verification and contract limits

The isolated baseline passed 1,116 tests before changes. Added 18 repository and
three mounted React tests: 1,137 deterministic tests, zero failed/cancelled/skipped.
The additional demo/theme/scanner gates retain 27/29/10 passing tests respectively.
Application, test and demo TypeScript, full ESLint (zero errors/warnings), native
Deno checks, normal/demo builds, bundle/source security and demo isolation pass.
CI changes only the label and exact passing-count assertions from 1,116 to 1,137;
push triggers, action pins and read-only permissions remain identical.
Hosted CI has NOT run. Actionlint and a YAML parser are unavailable in this
worktree. Workflow review verified only three exact count substitutions, with no
YAML structure or expression changes. Existing build chunk-size warnings remain.

Tests exercise two independent synthetic IndexedDB connections, stale Task,
Planning and History writes, correct explicit retries, reopen, revision/data
rollback, quota failure, duplicate execution, ownership/domain mismatch and
unchanged v2 records across all eight ports. Rejected upgrades preserve old rows
and schema. Mounted actual providers exercise stale callbacks, History/XP
reconciliation, visible conflicts and A → B → A lifetime fencing without fetch.
The stronger History test reproduced a stale full snapshot borrowing the latest
service revision; the final implementation rejects that path even after refresh.

Failure reconciliation reads the committed database; it does not save a merged
snapshot or replay an action. Conflicts remain errors until an explicit valid
operation succeeds. Concurrent edits can therefore require user review. Successful
ordinary writes stamp only their unchanged input after native commit, never an
unrelated earlier snapshot. Async optimistic acceptance is not durable success.

These are application-level concurrency guards, not a capability boundary against
hostile same-origin code. Deliberate low-level database writes and intentionally
supplied current authority are trusted internal operations. No cloud/RLS/auth
contract is changed. No new local route, preference flag, fixture on a real account
or personal-data migration is introduced.

## Stage C architecture stop condition identified by the writer audit

Source evidence: `useFocusSession.ts` binds hydration to Supabase Auth identity
and restores an account-hashed localStorage timer (lines 65–88). Finalization
awaits `recordFocusCompletion`/History append and only then clears localStorage
(lines 146–162). `focusSession.ts` derives elapsed time from wall-clock timestamps
and pause totals (lines 90–97); a browser timer is only a display refresh. No
workspace-local canonical session port participates in the eight-port factory.

IndexedDB cannot transact with localStorage. A crash between History commit and
timer cleanup leaves two authorities; choosing an account-owned session for an
anonymous local workspace would also require explicit adoption/ownership rules.
The bounded follow-up design must establish a workspace-owned session repository,
stable finalization identity/receipt, one transaction for session retirement and
History, read-only reconciliation of legacy timers, and explicit suspension/clock
uncertainty. Do not infer focused work solely from recovered wall-clock duration.
This changes the session protocol and requires separate design approval; no Focus
storage migration or implementation is attempted in Stage B.

Habits already replace definition/completion collections together, but
`HabitExecutionContext` separately queues that snapshot and History append for
completion/reversal. The new History fence cannot make the Habit half atomic or
roll it back. Explicit parent execution similarly uses the existing Coordinator
and independent Planning/Task/History writes. Planning snapshot CAS prevents
stale replacement, but does not create a multi-domain parent operation. There is
no new guarantee for these failure windows, concurrent Habit edits, or XP recovery.

The sprint must stop at the Stage C protocol gate if this remains true after the
verified Stage B commit. Stage D requires Stage C PASS and must not be substituted
with JSDOM/fake-indexeddb results. No actual browser, mobile, eviction, power-loss,
cross-device exactly-once or complete-system crash-safety certification is claimed.
