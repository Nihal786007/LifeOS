# Local execution interruption and recovery evidence V1

Base implementation: `6aaceb4a658d40347a42c8135a52f57f0064bca2`.
Scope and failure matrix: [execution integrity audit](./universal-execution-integrity-v1.md).
This is synthetic internal engineering evidence, not a public local-mode release.

## Recovery contract

| Service/UI status | Meaning | Allowed next step |
| --- | --- | --- |
| saving | Accepted for processing; no durable completion yet | Wait; no saved claim |
| saved | Native transaction completed with domain writes and receipt together | Rehydrate canonical read models |
| recovered | Read-only lookup verified the matching historical commit receipt | Do not replay; read current domain state separately |
| failed | No successful commit for this attempted command; a known native failure/preflight rejection occurred | Inspect reason; resolve storage/scope/integrity issue, no destructive reset |
| unknown | Dispatch occurred but reliable acknowledgement was lost | Additional covered execution is blocked; call reconcile with original operation UUID, Task ID and desired state |
| not-recorded | Serialized read after this service's pending work found no receipt | No automatic retry; caller may explicitly retry after reviewing current state |

Use the original command and a current matching WorkspaceLifetime when calling
the Task repository's execution.reconcile(). Do not accept arbitrary recovery
payloads, forge a Supabase identity or pass the result into another workspace.
The service exposes this recovery API; this sprint does not add a public recovery
panel. Unknown outcomes are not automatically retried, including after a timeout.
No timer-driven or background operation replay is introduced.

A receipt proves an earlier atomic commit. Later authorized Task reopening or
History deletion can change current data; reconciliation never resurrects those
records or awards. The receipt is not itself a second XP ledger. XP is still
derived by existing History/XP services. Numeric execution IDs remain nonunique;
remove(id) preserves existing all-occurrence semantics. Corrupt/incompatible
receipts fail closed. An already-completed Task with missing completion evidence
or inconsistent Planning state needs explicit review, not a fabricated repair.

Canonical Task and Planning reads update asynchronously after commit. The local
commit-read refresh is scope/version fenced and performs no replacement write.
The receipt certifies the database transaction, not simultaneous rendering of
every React read model. Other legacy full-snapshot mutations must not be treated
as participating in this unit of work.

## Executed synthetic proofs

13 new storage/recovery tests plus three mounted recovery tests:

- Abort after every domain write and receipt request succeeded, then reopen: no Task, Planning,
  History or receipt fragment survives; unrelated records remain intact.
- Drop acknowledgement after actual native commit: unknown; no blind replay;
  reopen and receipt lookup recover the fact without another award.
- Drop acknowledgement of an abort: unknown; absence is established read-only;
  only a separate explicit retry applies the command once.
- Task reversal/recompletion: Weekly/Monthly/Goal reversal events follow the
  existing engines; recompletion awards no additional XP (12 records across three
  batches, original total retained).
- Independent clients, distinct and identical command IDs: latest native reads,
  one changing completion batch and one atomic receipt for the identical command.
- Retirement before native dispatch in mounted A → B → A: old callback fails;
  B data/XP stay unchanged. Retirement after write dispatch may commit only to A.
- Authorized History deletion keeps exact canonical semantics; receipt lookup
  does not restore deleted History or invent compensation.
- Missing historical completion evidence and foreign/payload-bearing receipts
  are rejected without modification or guessed recovery.
- Existing confirmed Focus completion reopens as one zero-XP event and uses its
  existing same-session lookup. This is not cross-tab Focus exactly-once proof.
- Versionchange retires execution; old-version code rejects incompatible reopening
  while committed Task/History/receipt rows remain intact.
- A reproduced early-return gap in the existing Task persistence barrier is fixed:
  it now waits for atomic execution and rejects unconfirmed outcomes. Factory settle
  uses the same gate; current reads remain available to inspect saved data after failure.
- Mounted unknown status is an alert, not a false failure/success; read-only
  reconciliation restores the recovered status without a second mutation.
- Existing Habit completion/reversal reopens exact records with zero XP.
  Its Habit and History transactions remain separate and are not crash-certified.

The inherited storage suite also tests blocked upgrades, rollback, quota errors,
native request lifetime, close and owner metadata. Tests use separate synthetic
fake-indexeddb factories; interruption means injected native abort or intentionally
lost acknowledgement, not actual browser process termination or power loss.

## Explicit exclusions and release blockers

Covered: local Task complete/reopen through the factory's capability, their actual
automatic Planning transitions and History, and read-only receipt reconciliation.
Competing covered transactions serialize on the shared records store.

Not covered: overlapping legacy snapshot writes, explicit parent mutations,
cross-domain Habit execution, Focus timer/ledger atomicity, concurrent cross-tab
Focus deduplication, ATLAS audit+mutation atomicity, cloud execution transactions,
multi-device execution, receipt compaction, or migration/repair of prior split state.
The unchanged permission/fingerprint checks remain required before ATLAS adapters;
this capability is not a new ATLAS tool and adds no autonomous permissions.

Browser suspension/termination, physical power failure, storage eviction,
iOS/Android and actual independent tabs are NOT TESTED. There is no safe existing
authenticated-free browser entrypoint for this internal workspace; adding public
local mode or bypassing normal Auth is outside scope. No live browser/backend
verification is claimed. There is no personal backup/restore or PWA implementation.

Next: reviewed common-writer/revision coordination for remaining mutations and
physical-browser termination/concurrency tests, then protected recovery/export
before real personal-data use. Do not infer public readiness from these tests.

## Final executed gates and preservation

1,116/1,116 deterministic tests, zero failures/cancellations/skips: independently
rechecked base 1,082 + 18 Stage B + 16 Stage C. Existing demo 27/27, theme 29/29,
scanner 10/10; app/test/demo TypeScript; full ESLint with zero errors/warnings;
both native Deno checks; normal/demo builds; source/bundle security, demo isolation
and whitespace checks passed. Existing large-chunk warnings remain. Actionlint
was not on PATH; workflow review verifies only count assertions/text changed,
with pins, permissions and triggers preserved. No hosted CI was run.

Preservation uses source-byte SHA-256 plus branch/HEAD/status/index snapshots for
all 15 pre-existing worktrees, including unfinished Daily Planning and V2.7,
original HTTPS/recovery work and all completed Universal checkpoints. All match.
Ignored data/credentials are excluded from the hash inventory. No live user data,
backend operation, remote push, merge or deployment occurred. Stage C adds tests,
evidence/CI count updates, tightens the existing local persistence barrier after
a failing regression proof, and corrects an obsolete History-service comment.

## Exact sprint source inventory (22 paths)

- `.github/workflows/ci.yml`
- `docs/universal-execution-integrity-v1.md`
- `docs/universal-execution-recovery-v1.md`
- `src/context/PlanningExecutionContext.tsx`
- `src/context/PlanningStateContext.tsx`
- `src/context/TaskContext.tsx`
- `src/data/local/createLocalDataServices.ts`
- `src/data/local/indexedDBCanonicalRepositories.ts`
- `src/data/local/localTaskExecution.ts`
- `src/data/tasks/asyncTaskRepository.ts`
- `src/data/tasks/taskExecutionBoundary.ts`
- `src/engines/ExecutionKernel.ts`
- `src/engines/XPAutomationEngine.ts`
- `src/engines/XPAwardEngine.ts`
- `src/services/ExecutionHistoryService.ts`
- `src/services/ExecutionService.ts`
- `tests/data/localExecutionFixtures.ts`
- `tests/data/localExecutionRecovery.test.ts`
- `tests/data/localTaskExecution.test.ts`
- `tests/workspace/localExecutionMounted.test.ts`
- `tests/workspace/localRecoveryMounted.test.ts`
- `tests/workspace/workspaceHarness.ts`

Stage B contains 18 paths; Stage C contains nine (five overlap). No dependencies,
authentication files, backend schema or production configuration are changed.
