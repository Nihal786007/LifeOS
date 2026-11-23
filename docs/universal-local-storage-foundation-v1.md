# LifeOS Universal — Goal 2A local storage foundation

## Preserved Goal 1 and bounded scope

Goal 1 was reviewed and preserved in the single local commit
`0f6d985933c08b9d1006cbde5f35f48de299586d`:
`feat(universal): establish workspace identity and provider boundaries`.
Its parent is `939a1e96024d7d88d7075f9957c43c5bd59d4f93`, its scope is exactly the
sixteen approved files, and the foundation worktree is clean. The full 982-test
suite, targeted TypeScript/lint and staged security/whitespace checks were rerun
before commit. No push or other Git remote operation was performed.

The unused `C:\Projects\LifeOS-universal-local-storage-v1` destination and
`feat/lifeos-universal-local-storage-v1` branch were created from that commit.
Goal 2A adds native IndexedDB infrastructure and one Capture repository proof.
It does not enable Local Personal Mode, assemble local DataServices, change the
existing startup, migrate records, or alter any domain engine or authorization.

## Canonical repository contract audit

The existing eight ports remain unchanged:

| Port | Existing contract and consistency implications |
| --- | --- |
| Tasks | Async initialization, fresh `readCurrent`, `replace`, subscriptions and `waitForPersistence`. The synced implementation's persistence barrier includes uploads; a future local implementation must explicitly promise only its local assurance. Whole-collection replacement needs conflict/lost-update review. |
| Planning | Initializes and replaces one state containing Goals, Monthly Outcomes and Weekly Focus. Related rows must be handled together; this does not itself atomically persist Tasks or History. |
| Habits | Initializes/replaces definitions and completions together and publishes snapshots/errors. Habit execution separately appends History. |
| Execution History | Initialize/read/replace/append/remove/clear, persistence barrier and subscriptions. Repository-generation guards belong to the existing service. XP is derived from History, not a new independent persisted XP table. |
| Captures | Async initialize, exact-ID insert/delete and snapshot/error events. There is no update method, read-current method or new durability receipt in this interface. |
| Profile | Initializes a nullable singleton, replaces it asynchronously and publishes snapshot/error events. |
| ATLAS Memory | Synchronous cached load/save/clear/subscribe, plus async initialization and persistence state. Synchronous acceptance must not be described as confirmed disk persistence. |
| Notification state | Similar cached synchronous operations plus async initialization/persistence state; includes preferences and read/dismissed identifiers. |

Implementation differences:

- Demo memory repositories implement the ports with disposable cloned state; their
  persistence barriers deliberately do not claim durable saves.
- Legacy localStorage repositories use JSON and synchronous whole-collection
  writes, mostly account-neutral keys. Their source inspection distinguishes
  missing/invalid input, but some load methods return an empty fallback. They
  provide no multi-domain transaction or complete user backup mechanism.
- Unbound PowerSync repositories use local SQLite and migration markers, with
  localStorage as a legacy source. They can operate without a server connection
  but still depend on the SDK. Authenticated repositories additionally map cloud
  row UUIDs, canonical entity IDs and `user_id`, and synchronize through the
  existing authorized connector. Neither version is replaced here.
- Existing schema versions, per-domain migration markers and local/cloud row
  representations are separate concepts. This new database has its own explicit
  version; it never silently adopts or rewrites those existing databases.

ExecutionCoordinator/ExecutionKernel, planning recalculation, History and XP span
multiple providers/repositories. Separate successful writes are not one atomic
operation. Goal 3 must address this; the new substrate does not retroactively make
the existing execution pipeline crash-atomic.

## Storage contract

`LocalWorkspaceDatabase` accepts a validated LOCAL WorkspaceIdentity only. It
copies/freezes the identity and derives the stable database name
`lifeos-universal-local-<canonical UUID>`. A cloud tag, bare UUID string or malformed
namespace cannot select this storage through the workspace API. IDs are not
authentication credentials or an encryption mechanism.

Version 1 creates two stores:

- `metadata`, key path `key`, containing the exact workspace owner and version.
- `records`, compound key `[collection, id]`, with the `by-collection` index.

Open validates owner, version, stores, key paths, index shape and generation
configuration. Missing/incompatible metadata fails closed without repairing or
deleting records. Future database versions reject old application code. Version
1 supports fresh creation only; no production version-2 migration is supplied.

The transaction port supplies exact get/add/put/remove and collection list, plus
explicit result/abort. Missing records return undefined; an empty collection is
an empty array. Record values use native structured cloning. Domain validation
belongs to the repository codec rather than another Task/Planning model.

Transaction work and get/list callbacks must schedule requests synchronously,
inside the active IndexedDB transaction or request event. Promise-returning work
and callbacks are rejected and aborted. No network, timers or arbitrary awaits
are permitted inside transaction work. This avoids depending on a transaction
remaining active across unrelated event-loop work.

The promise resolves only on native transaction `complete`, never on individual
request success. Request errors, explicit aborts, callback exceptions and clone
errors reject through the transaction abort path. A callback can stage its return
value before completion, but this does not acknowledge a write early.

Assurance is **IndexedDB transaction committed**, not guaranteed physical-media
flush, survival of device failure, storage eviction or cloud synchronization.
A single native batch is atomic; separate domain transactions are not combined.
The distinction follows the [IndexedDB transaction lifecycle](https://www.w3.org/TR/IndexedDB-3/#transaction-lifecycle).

## Capture vertical slice

Captures were selected because the canonical async port supports small exact-record
operations without executing planning, History or XP mutations. It also exercises
the historical deletion-safety concerns directly. Profile lacks deletion, while
Tasks/Planning introduce larger whole-snapshot and execution consistency issues.

`IndexedDBCaptureRepository` implements the existing AsyncCaptureRepository.
Insert prepends; initialize reads fresh committed state; delete targets only the
exact canonical ID. Duplicate IDs reject rather than overwrite. Unknown delete
IDs are no-ops. No Capture update API was invented. Generic storage `put` update
semantics are tested separately.

Stored values contain a version, non-negative insertion ordinal and the original
Capture. Increasing ordinals preserve insertion order without rewriting unrelated
rows. They are not inferred creation times or cloud sort keys. IDs, text, timestamp
strings and cloneable extras survive round-trip unchanged. Canonical numeric IDs
including zero are retained; malformed IDs/types and corrupt envelope/order data
reject. Existing string semantics are preserved, including legacy unknown date
strings; dates are not normalized or guessed.

Insert uses a single read-modify-write native transaction, so concurrent clients
cannot both choose an ordinal from the same stale snapshot. The current slice
scans the Capture collection to validate/order it; large-history performance and
paging are not certified. Inputs are cloned before asynchronous initialization;
read and event snapshots are detached. No localStorage source is read or migrated.

## Observations, concurrency and lifecycle

Same-realm observers invalidate only after commit. Optional BroadcastChannel
messages carry collection names only, not personal records, credentials or write
authority. Receiving a message causes a fresh read of the already-bound database.
Invalidation hints may repeat/coalesce; they are not an exactly-once event journal.
Revision fences prevent older refreshes from replacing newer snapshots. Without
a channel, same-realm updates work; other tabs need explicit fresh initialization
or future application refresh handling.

Open is shared per instance, has a bounded timeout, rejects blocked upgrades and
aborts abandoned upgrade transactions. A late successful abandoned connection is
closed. `versionchange` closes/retires old connections so upgrades can proceed.
Unknown closure retires the connection; subsequent operations reject. No silent
reopen, schema downgrade, reset or deletion is attempted.

`close()` is terminal and graceful: active native transactions may finish, while
new operations reject. It removes subscriptions/channels and never deletes data.
Repository `dispose()` retires only that port; the workspace owner must separately
close the shared database. Retiring A never redirects its repository into B.
Already-dispatched native writes cannot be undone by disposing the port.

Errors have fixed safe messages and typed categories: unavailable, blocked,
timeout, closed, version/schema mismatch, invalid record/transaction, quota,
constraint, abort and transaction failure. Raw error messages and Capture content
are not logged or attached as diagnostic causes. Observer exceptions cannot turn
a committed save into a reported operation failure.

This is application-level isolation, not protection from malicious scripts with
the same origin. No local data encryption, independent backup or recovery claim
is made. Clearing browser/device storage or losing the device can lose all data.

## Verification

Pinned **fake-indexeddb 6.2.8** is a development-only test dependency, verified
against its npm metadata, integrity and [upstream repository](https://github.com/dumbmatter/fakeIndexedDB).
It has no runtime dependencies and is Apache-2.0 licensed. No application runtime
dependency was added; package/lock changes contain only this test package.
The package's force-close declaration incorrectly types a constructor where its
implementation/example takes an instance. A documented test-local function cast
corrects that mismatch without disabling TypeScript or changing installed files.

- Focused coverage: **61/61** — 35 substrate/lifecycle and 26 Capture cases.
- Full deterministic suite: **1043/1043**, zero failed/cancelled/skipped, including
  the preserved 982-test baseline and all 61 new cases.
- Demo integration **27/27**, theme **29/29**, scanner **10/10**.
- Application/test/demo TypeScript, focused/full ESLint, both Deno entrypoint
  checks, normal/demo builds and source/bundle/demo-isolation checks passed.
- Existing large-chunk build warnings remain; no warning threshold was weakened.
- CI changes only its descriptive label and exact count: 982 to 1043. Existing
  zero-skip checks, permissions, pins, jobs and branch triggers remain intact.
  No hosted CI result is claimed; this branch is not enabled for push CI.

Failure tests include request success followed by abort, atomic duplicate-key
rollback, quota/clone/error propagation, owner/schema corruption, blocked and
failed upgrades, async callback rejection, timeouts with a controlled clock,
native connection closure, concurrent clients, disposal and no fetch usage.
A failing schema-corruption test proved that metadata key paths needed explicit
validation; the implementation was corrected and the full suite rerun.

All tests own fresh in-memory IDBFactory instances, close their connections and
delete only those factories' synthetic databases. No real browser profiles, cloud
accounts, retained personal databases or original Capture records were accessed.
Quota/security failures use fault injection. Reopen is a simulation in the same
test process, not a browser restart, disk persistence or real quota-pressure test.
Low-level version-1 to version-2 upgrade lifecycle tests use synthetic schemas;
they do not establish a future product data migration.

## Compatibility limits and next checkpoint

Real Chrome, Safari, iPhone/iPad installed-app, eviction, power-loss, background
suspension and cross-process tab behavior remain NOT TESTED. Browser-native
IndexedDB/structuredClone and optional BroadcastChannel are required as documented;
Safari transaction lifetime, quota/private-mode and storage-pressure behavior need
real-device evidence. Blocked/versionchange behavior is tested synthetically;
successful transaction completion is not a guarantee against browser eviction.
See [MDN's IndexedDB usage guidance](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API/Using_IndexedDB).

The twelve original protected worktrees retain their opening source hashes,
HEADs/statuses/indexes. Goal 1's source contents are unchanged; its only authorized
state transition is the local preservation commit and clean index/worktree.
Inventories exclude ignored dependencies, generated builds and private databases.

Goal 2A changes remain uncommitted with an empty index. No public local route,
Auth change, DataServices integration, production migration, backend operation,
backup/restore, AI adapter, UI redesign, push, merge or deployment was performed.
The original Capture-loss incident remains unresolved; no recovery is claimed.

**PASS for Goal 2A's synthetic storage-foundation scope.** Recommended next step:
review this checkpoint, then separately authorize Goal 2B for one canonical Task
repository and its local persistence/conflict semantics. Full multi-domain
Execution/History/XP consistency remains Goal 3. Do not enable public personal
mode or claim cross-device durability before the later recovery/device gates.
