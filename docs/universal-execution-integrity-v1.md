# Universal execution integrity V1 — audit and bounded contract

Base: `8affe753790da588075e0c0013bf870519cee82b`. Synthetic local work only.
No public mode, cloud configuration, personal-data migration or deployment.

## Stage A — actual mutation/failure matrix

| Operation | Authoritative records / write order | Failure window / possible inconsistency | Current detection | Safe repair / required test |
| --- | --- | --- | --- | --- |
| Task complete | PlanningExecutionContext → ExecutionCoordinator → ExecutionService → ExecutionKernel; Kernel appends optimistic History first; applyState separately replaces Planning then Tasks | History/XP can commit while Task remains incomplete; Planning can commit without Task | Per-port errors, no cross-domain operation evidence | No guessed rollback or fabricated event. Atomic fresh-read Task/Planning/History commit; abort-after-request tests |
| Task reopen | Same path; task_uncompleted and automatic parent reversal events | Incomplete Task, completed parent or missing reversal History | Same per-port limitation | Cover with the same atomic Task desired-state boundary; reopen/recomplete anti-farming tests |
| Goal-linked Task | Relationship snapshot captured before mutation; PlanningKernel derives Weekly → Monthly → Goal progress; PlanningTransitionEngine creates parent events; XPAutomationEngine uses History type/entity keys | Parent flags/events/XP and Task can disagree after independent commits | Canonical reads expose values but cannot infer the original intent | Commit computed states and exact engine records together; final-child/cascade tests |
| Explicit parent completion/deletion | Existing coordinator/Kernel plus separate full snapshots | Larger cascade may split across ports | No durable command identity | Outside first slice; retain existing behavior, no automatic repair; future parent-command work |
| Habit completion/reversal | HabitExecutionEngine → optimistic Habit replacement → History append, separate native transactions | Completion and History/XP can disagree | Habit and History persistence errors separately | Separate future Habit unit of work; demonstrate boundary without claiming atomicity |
| Focus completion | buildFocusCompletionRecord → appendConfirmed; zero XP, session-ID lookup plus realm-local inFlight; active timer state separate from History | Confirmation can be lost; competing realms may append the same session; timer cleanup separate | Existing session-ID read and confirmed History receipt | Read-only session reconciliation; no automatic replay. Existing Focus tests retained; cross-tab exactly-once excluded |
| History append/delete | Existing repository append/remove/clear commits one History collection transaction; duplicate numeric execution IDs are supported; remove(id) removes all matching occurrences | Changes XP legitimately; numeric IDs alone do not identify one unique occurrence | History status/current read; XP is derived sum | Preserve semantics; never infer global event identity from Date.now(); deletion/XP tests |
| Captures | AppContext optimistic cache → exact insert/delete → native commit | Failed optimistic view may differ until reload, but a Capture transaction does not split domains | Promise rejection and Capture persistence status | Read authoritative exact ID; no reset or guessed restore; existing storage tests |
| ATLAS mutation | Permission/reference/fingerprint checks → canonical adapter acceptance → separately persisted audit | Acceptance is not durable mutation; audit can fail independently; post-dispatch exception is unknown | Existing truthful outcome and receipt types, no durable replay journal | Do not expand ATLAS permissions or treat payload fingerprints as recovery IDs; keep all existing tests |
| Workspace retirement/restart | WorkspaceLifetime and repository-generation guards stop stale callbacks; dispatched transactions may finish only in original database | Old callback must not dispatch against a later A or B; restart has no original command intent | Identity fences, owner metadata, per-port hydration | Assert scope before dispatch and inside native work; durable receipt plus authoritative reopen; no cross-account recovery |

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

Factory settle waits for covered executions plus queued port writes. A typed
failed/unknown execution outcome remains visible in execution status; settle is
not itself an execution success receipt. Callers must inspect execute()'s result.
Closing can allow an already-dispatched transaction to commit to A; it cannot
redirect that transaction or its status subscriptions into B.
