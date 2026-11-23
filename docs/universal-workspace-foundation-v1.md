# LifeOS Universal — workspace foundation V1

## Objective and source

V1.24 Goal 1 only: separate canonical domain composition from authenticated
application composition and introduce explicit local/cloud workspace ownership.
This is infrastructure for the existing LifeOS, not another application.

Prior-work detection found no V1.23 foundation directory or branch. The unused
`C:\Projects\LifeOS-universal-foundation-v1` worktree was created on
`feat/lifeos-universal-foundation-v1`, based on
`939a1e96024d7d88d7075f9957c43c5bd59d4f93`. The integration remains unmerged:
main was verified at `5d67a98fc140f4b7b01e2bd0c957c3af9ed63aff`, PR #2 open.
No staging, commit, push, merge, deployment or production operation is included.

## Identity contract

`WorkspaceIdentity` is a tagged union: local `workspaceId` or cloud `userId`.
IDs are strict UUID-shaped strings, canonicalized to lowercase; factories return
frozen values. No identity is generated or persisted in this checkpoint.
`local:<id>` and `cloud:<id>` are different namespaces even for identical UUIDs.
Invalid/mixed/extra fields fail closed; absent identities do not compare equal.

An identity tag is not a credential or authentication receipt. A local UUID never
impersonates a Supabase user. Cloud access remains subject to Supabase Auth, RLS,
account readiness and existing repository/transport authorization.

## Provider composition

Normal startup remains:

```text
AuthProvider → AccountDataProvider → AuthDataBoundary
  → verified cloud workspace → CanonicalProviders → GoogleCalendarProvider → App
```

`CanonicalProviders` requires an explicit identity and complete DataServices
bundle. It preserves the original domain-provider order: App, Tasks, Planning
state, Goals, Monthly, Weekly, XP, Habits, Habit execution, Planning execution.
The subtree is keyed by the full workspace namespace. Auth and Calendar are not
part of this reusable domain composition. Normal startup has no local-mode route,
button, environment flag, auth bypass or automatic device-data adoption.

Repository objects and bundles are associated with their first workspace namespace
in a WeakMap. Relabeling them as another owner or mode is rejected. This catches
accidental wiring, not malicious JavaScript or false database ownership claims.
Bundles must have stable repository references and be replaced rather than mutated
in place. Real repository authorization remains the source of truth.

## Commit lifetime and asynchronous work

Workspace lifetimes activate in a layout effect and retire on replacement/unmount.
Equivalent identity objects and ordinary rerenders retain the lifetime. Returning
to A after B creates a new lifetime; an old A callback does not regain authority.
Changing the services bundle under the same owner also retires the previous scope.

Planning mutations check the lifetime before obtaining canonical state. Habit
mutation callbacks are fenced before dispatch. Capture/Profile entry points are
fenced; Capture create/delete check again after asynchronous initialization and
before repository mutation. Existing engines, ExecutionKernel, permissions,
approval fingerprints, action adapters and receipts are unchanged.

DataServices hydration is associated with the exact services bundle, so a previous
ready state cannot authorize new repositories. Replacement immediately gates
children, releases the old History repository and initializes the new one.
Existing History repository-generation fences reject stale hydration, watch and
audit completions. Operation acknowledgement is not promoted to durable success.

There is still one canonical application root per JavaScript realm: History is an
existing shared service. Concurrent independent roots are unsupported. This change
does not introduce a per-workspace History service or claim multi-root isolation.
Already-dispatched writes may complete against their original repository; retiring
a scope is not rollback or cancellation of an external effect.

## Synthetic mounted proof

The existing Node runner, React createRoot/act, JSDOM and TypeScript/VM technique
are reused. Actual canonical providers, contexts, kernels and XP processing run
against eight disposable in-memory repository ports. No Auth provider is mocked
to manufacture a session. There are no personal fixtures or live accounts.

Network and browser storage are blocked. The unused legacy database factory is a
throwing test port; cloud-service and live SDK imports are rejected by the harness.
This proves no mandatory cloud transport in the mounted composition. It does not
prove that the production bundle is free of PowerSync: legacy DataServices imports
and authenticated startup deliberately remain available.

Nineteen mounted cases cover local hydration, trusted synthetic Task execution,
Tasks/Goals/Captures/History/XP isolation, A → B → A, ordinary rerenders, repository
replacement, delayed History/Task hydration, retired watches, stale mutation
callbacks, Capture initialization races, delayed audit confirmation, unmount,
StrictMode, repository relabeling/sharing rejection, hydration errors and different
local/cloud tags. Eleven pure identity cases cover namespace/equality/validation.

Most isolation tests assert zero repository writes. The canonical execution case
intentionally mutates only synthetic memory and exercises the real XP pipeline.
The delayed audit case also writes only its original synthetic memory repository.
These are mounted React tests, not real-device or authenticated browser evidence.

## Regression evidence

- Deterministic suite: **982/982**, zero failed, cancelled or skipped.
- New workspace coverage: **30** cases (19 mounted + 11 identity), included above.
- Existing account-identity suite: **18/18**, included above. Its shallow composition
  harness now follows the extracted provider and additionally asserts the cloud
  subtree remains inside AuthDataBoundary. No auth assertion was suppressed.
- Separate demo/theme/scanner suites: **66/66** (27 + 29 + 10), zero skipped.
- Application, test and demo TypeScript: passed.
- Full repository and focused ESLint: passed, zero warnings.
- Normal and isolated demo builds: passed; existing large-chunk warnings remain.
- Both native Google Calendar Deno entrypoints: check passed; no server started.
- Source, bundle, demo isolation and whitespace scans: passed, with explicit
  scanning of new untracked checkpoint files as well as tracked source.
- Workflow change is only the deterministic label and exact counts: 952 → 982.
  Zero-skip assertions, pins, read-only permissions, triggers and gates remain.
  Exact-text comparison against the original workflow verifies this restricted
  delta. Actionlint was not available on PATH; no new validator was installed.
- No hosted CI run is claimed. This branch is not in the push allowlist.

The first broad run exposed the old shallow provider-key harness assumption; it
was repaired and the complete suite rerun. An initial broad callback-wrapper
approach caused React lint errors in AppContext; explicit entry/await guards
replaced it without disabling lint rules. Initial build/log writes were blocked
by filesystem permissions; authorized isolated-output checks were then rerun.

## Preservation and remaining limitations

Opening and ending aggregate SHA-256 inventories of tracked and nonignored
untracked source matched for all twelve pre-existing worktrees. Their HEADs,
branches, working-tree statuses and empty indexes also matched. Ignored generated
folders and private runtime databases were not inventoried. Daily Planning and
V2.7 changes remain preserved and unmodified.

No Supabase, PowerSync service, Google API, cloud data, public demo, certificate,
firewall, router or authentication configuration was changed. Public dependency
packages were used for installation/type resolution; that is not a backend call.
Package manifests/lockfile and backend/ATLAS/engine source remain unchanged.

Not delivered: production local persistence, export/import, migrations, crash-atomic
domain execution, offline/PWA installation, local ATLAS action authorization,
real-device certification, cloud adoption or sync. The historical missing Capture
`1791469625102` remains an unresolved data-loss incident; no recovery is claimed.

## Result and next gate

**PASS for Goal 1's synthetic foundation scope.** All changes remain uncommitted.
Next recommended checkpoint is Goal 2: transactional local repositories behind
the existing ports, separately authorized. Do not enable a public personal edition
until persistence, consistency and independently verified recovery gates pass.
