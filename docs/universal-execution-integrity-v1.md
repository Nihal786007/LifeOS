# Universal execution integrity V1 — audit and bounded contract

Base: `8affe753790da588075e0c0013bf870519cee82b`. Synthetic local work only.
No public mode, cloud configuration, personal-data migration or deployment.

## Stage A — actual mutation/failure matrix

| Operation | Authoritative records | Write order at starting base | Failure window | Possible inconsistency | Current detection | Safe repair | Required test |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Task complete | Tasks, Planning, History; XP derived | ExecutionService → Kernel optimistic History → Planning replace → Task replace | Between independent transactions | History/XP without completed Task or matching Planning | Per-port errors only | Atomic fresh-read unit, never fabricated compensation | Abort after successful requests |
| Task reopen | Tasks, Planning, History | Same coordinator/Kernel path, then snapshots | Reversal commits can split | Incomplete Task with completed parents/missing reversal events | Per-port errors only | Same atomic desired-state unit | Reopen/recomplete anti-farming |
| Goal-linked Task | Task relationship snapshot; Weekly/Monthly/Goal flags and events | Snapshot → PlanningKernel → transition events → XPAutomationEngine → History → independent domain writes | Any inter-domain gap | Parent events/progress/XP disagree with Task | Reads expose values but not original intent | Commit exact existing-engine result together | Last-child completion cascade |
| Explicit parent operations | Parent, children, History | Coordinator/Kernel → independent snapshots | Larger cascade split | Some children/parents/events updated | No durable command identity | Separate future parent-command work; no guessed repair | Future parent interruption proof |
| Habit complete/reverse | Definitions, dated completions, History | HabitExecutionEngine → Habit replace → History append | Between Habit/History commits | Completion without matching event or reverse | Separate persistence errors | Future Habit unit; preserve originals | Successful reopen only in this sprint |
| Focus completion | History; active timer separately stored | Session lookup/inFlight → appendConfirmed → timer cleanup | Lost acknowledgement; separate timer cleanup | Duplicate session across realms or stale timer | Session-ID lookup, confirmed History receipt | Read-only lookup; no blind replay | Reopen zero-XP ledger, no cross-tab claim |
| History append/delete | History occurrences; XP derived | Optimistic service snapshot → one repository transaction | Before native completion | Cache differs from persisted events; IDs nonunique | Status/current read | Preserve exact remove-all-matching-ID semantics | Delete/reopen, no event resurrection |
| Captures | Exact Capture row | Optimistic cache → insert/delete native transaction | Before native commit | Optimistic cache differs until reread | Promise rejection/status | Read exact authoritative ID; no guessed restore | Existing rollback/exact-target tests |
| ATLAS mutation | Canonical adapter state, separate audit | Permission/reference/fingerprint → adapter → audit | Post-dispatch/audit failure | Accepted operation with unknown persistence or unconfirmed audit | Existing outcome/receipt contracts | Retain no-replay policy and approval boundary | Existing permission/receipt suites |
| Workspace/restart | Scoped repositories and owner metadata | Lifetime/generation guard → original DB dispatch → callbacks | Retirement or acknowledgement loss | Stale callback or unrecognized earlier commit | Scope fencing/per-port hydration | Receipt lookup in same owner; no reset | Mounted pending A → B → A, restart |

At the starting base, Task/parent/Habit methods return after in-memory acceptance,
not a shared durable boundary. Task creation explicitly reports canonical acceptance.
History append/remove return optimistic snapshots; appendConfirmed awaits its
repository promise and validates its result. Capture methods await insert/delete
but update the cache first. Focus awaits confirmed History only. ATLAS keeps
canonical acceptance, operation outcome and audit persistence distinct.

Risk classification: split-domain execution is a **demonstrable risk/contract
limitation**; coalesced optimistic filters hiding a committed view became a
**confirmed defect**, reproduced and fixed in Stage B. Numeric ID ambiguity and
independent audit persistence are **contract limitations**. Actual termination,
power loss, suspension and eviction are **unknown without real-browser/device
testing**. No real personal-data incident is inferred from these synthetic proofs.

Confirmed source defect/contract limitation: trusted UI execution currently accepts
in-memory changes before multiple independent transactions settle. This is a
demonstrable split-commit risk, not evidence that any real user experienced loss.
XP is derived, not an independent stored ledger. Native request success is not
transaction completion. Device termination, suspension, eviction and power loss
remain unknown without physical-browser/device evidence.

## Stage A decision — PASS, narrow first vertical slice

Choose Option 1: one native readwrite transaction in the existing per-workspace
database. Read fresh Tasks, Planning and History inside it; invoke the existing
ExecutionService and a side-effect-free preparation phase of ExecutionKernel;
persist their result and a small command receipt in that same transaction.
The existing execute() behavior delegates to preparation and retains its normal
History append for cloud/legacy callers. No second business-rule engine is added.

Receipts are atomic idempotency evidence, not a separate write-ahead journal or
replay protocol. A receipt and its associated domain changes either commit
together or neither commits. Use a distinct UUID operation identity, bound to
workspace, Task and desired state. Never treat numeric execution IDs as unique.
Repeated receipt lookup performs no domain replay. Missing receipt means only
not recorded as of the serialized read; do not automatically retry unknown work.

First guarantee: local Task completion and reopening, including their actual
automatic Planning transitions and History/derived XP. Native failures preserve
previous records. Covered commands read latest committed state and serialize with
other covered commands. Existing raw full-snapshot writes and explicit parent,
Habit, Focus and ATLAS operations are not thereby made crash-consistent. Competing
legacy snapshot writers remain outside this guarantee; no global exactly-once claim.

Integration: an optional, typed Task execution capability on the existing Task
port, populated only by the local factory. PlanningExecutionContext selects it
only with a matching active local WorkspaceLifetime; cloud fallback is unchanged.
Consumers receive commit-aware service status; canonical subscriptions rehydrate
only committed results. No async work keeps an IndexedDB transaction alive.

Planned scope: ExecutionKernel preparation extraction; narrow Task boundary types;
local atomic coordinator/factory; existing PlanningExecutionContext selection and
minimal status; contract/mounted tests; documentation and CI count only. Existing
auth, backend providers, RLS, permission/fingerprint rules and all protected
worktrees stay unchanged. This is bounded coordination, not an ExecutionKernel rewrite.

## Stage B implementation and local gate

PASS: 1,100/1,100 deterministic tests (baseline 1,082 + 15 atomic contract tests
+ three mounted integrity cases), zero failed/cancelled/skipped. Existing 27 demo,
29 theme and 10 scanner tests passed. App/test/demo TypeScript, full ESLint (zero
errors/warnings), both native Deno checks, normal/demo builds, source/bundle,
isolation and whitespace checks passed. Existing chunk-size warnings remain.
CI changes only exact count assertions and descriptive text; no permissions,
triggers or action pins change. No hosted run is claimed.

Files: ExecutionKernel preparation; explicit runtime import extensions through
ExecutionService/XPAutomationEngine/XPAwardEngine (native Node compatibility);
Task execution capability/types; local atomic adapter and factory composition;
PlanningExecutionContext local selection/status; Task/Planning commit-read hydration;
test harness generic async return compatibility; synthetic contract/mounted tests;
CI count and this audit. No dependency changes.

A reproduced mounted defect was fixed: coalesced watch notifications can leave
optimistic expected-snapshot filters hiding an atomic commit. The local execution
status now triggers read-only, generation/version-fenced Task/Planning rehydration,
not another replace/persistence write. Its regression fails before the correction
and passes afterward. Existing cloud/legacy ports have no capability and do not
enter this path. UI success says only "saved on this device" after transaction
completion; failure preserves prior saved data; unknown requires reconciliation.

Local commands drain previously queued Task/Planning/History writes, then read
latest state and schedule all requests synchronously within one native transaction.
Native abort/quota errors are failed outcomes. Unexpected post-dispatch errors are
unknown and block additional execution until read-only reconciliation; no automatic
retry occurs. An already-satisfied desired state is a no-op, with no new History/XP.
Missing completion evidence or contradictory existing Planning flags are rejected,
never guessed/repaired. Receipts contain only the nine declared primitive fields,
no Task text, approval fingerprints or private payloads. Receipt retention is
currently indefinite; safe compaction is future work. They are historical commit
facts, not a promise that an authorized later reversal/deletion never occurred.

Stage B factory settle waited for covered executions plus queued port writes but
was not itself an execution success receipt. Stage C tightens the existing Task
and factory persistence barriers: they wait for execution and reject failed/unknown
outcomes. Authoritative Task reads wait for execution but can still inspect prior
saved data after failure. Callers inspect execute()'s typed receipt/status for details.
Closing can allow an already-dispatched transaction to commit to A; it cannot
redirect that transaction or its status subscriptions into B.
