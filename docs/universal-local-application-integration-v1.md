# Synthetic local application integration V1

Internal test checkpoint, based on repository commit
`6aac6144c5d3bfb14e18dea792abb4516ff2ff67`. No public route or development
server entrypoint is added. The production application never imports this harness.

## What is actually mounted

The existing Node/React/JSDOM harness loads actual CanonicalProviders,
WorkspaceProvider, DataServicesProvider and Task, App, Planning, Habit and XP
providers. Its TypeScript loader preserves module identity, uses the actual
ExecutionHistoryService, rejects live SDK and service imports and replaces only
the unused legacy PowerSync database constructor with a throwing function.
The test explicitly supplies `local` UUID identities; it does not fabricate Auth.

Eight native-protocol integration tests inject the actual eight IndexedDB ports
using disposable fake-indexeddb factories. Real UniversalTaskTable and
MonthlyHabitCalendar components render. The Task table's actual completion button
dispatches through PlanningExecutionProvider, ExecutionCoordinator/ExecutionKernel,
History and the existing XP pipeline. Captures use actual AppContext operations.
The actual useAtlasCanonicalState hook mounts alongside the real deterministic
IntelligenceCoordinator, DailyBriefEngine and RecommendationEngine. No LLM is used.

## Executed workflows and evidence

| Workflow | Assertions |
| --- | --- |
| Planning | Create one Life Goal, one Monthly Outcome, one Weekly Focus, two Tasks through canonical planning mutations; verify four-level IDs and reopen exact records |
| Execution / UI | Click actual Task completion button; exactly one task_completed record; canonical XP equals History sum; a fresh provider root and reopened database retain records and XP without replay |
| Habits / UI | Create definition and dated completion through Habit execution; actual calendar displays habit; completion and identity survive reopen |
| Captures | AppContext creates two distinct Captures, deletes the exact selected ID, retains the other unchanged after reopen |
| A → B → A | Separate databases; every B render excludes A titles and XP; stale A closures reject even after returning to A; A-only notifications do not update B |
| Delayed hydration | Hold A's real repository initialization result, mount B, release A; no A Task appears under B |
| Deterministic ATLAS | Rank actual linked high-priority Task; existing goal-alignment contribution and recommendation evidence reference its ID; rerender does not write; fresh mounted root/reopened database yields grounded planning output |
| StrictMode / offline | Setup/cleanup replay, no automatic Task/History writes, retired scope rejects; blocked fetch count remains zero |

Tests use a fixed synthetic clock and bounded native request/event barriers, not
wall-clock sleeps. Repository reads that can flush subscribed updates run inside
React act; the first harness draft exposed act warnings, which were corrected
without suppressing warnings or changing application code. Tests assert an empty
React error log. The established in-memory workspace tests also remain enabled.

## Boundaries and remaining Goal 3 work

This is mounted React integration with an IndexedDB protocol implementation, not
physical browser/device certification. No real browser screenshot, native keyboard
accessibility, Safari/iPhone/Android storage, process-crash, cross-tab coordination,
backup, restore or eviction guarantee is claimed. No authenticated live session was
used. Existing Auth startup is unchanged and covered by isolated regression tests;
live authenticated backend behavior is NOT TESTED in this sprint.

Final local gates: 1,082/1,082 deterministic tests (1,074 Stage B + eight mounted
workflows), zero failed/cancelled/skipped; 27/27 existing demo tests, 29/29 theme
tests, 10/10 scanner tests; application/test/demo TypeScript; full ESLint with zero
errors/warnings; both native Deno entrypoints; normal and demo production builds;
source, client-bundle, demo isolation and whitespace checks passed. The 27 mounted
workspace cases include the eight new tests and 19 existing provider cases.
CI retains exact 1,082 pass/count assertions and its zero-skipped assertion;
only count text changed. Actionlint is unavailable locally, and no hosted CI run
was requested or performed. Normal/demo builds retain their existing size warnings.

Preservation checks compare tracked and nonignored untracked file bytes, branch,
HEAD, status and index against the sprint-start baseline: 13 other pre-existing
worktrees are unchanged, including Daily Planning, V2.7 and the original five
HTTPS/recovery edits. The Goal 2A worktree has the same source bytes and its
authorized Stage A commit, with a clean index/tree. Ignored personal data is neither
read nor hashed. No push, merge, deployment or live-data operation was performed.

Task/Planning/History persistence uses independent transactions. The tested successful
execution/reopen is not evidence of cross-domain crash atomicity. Synchronous Memory
and notification save remains optimistic until its persistence barrier succeeds.
There is no personal-data migration or production local-mode switch. Storage
namespaces are not encryption or protection against hostile same-origin code.
ATLAS remains deterministic and read-only in these tests, not autonomous.

Next bounded milestone: design crash-consistent canonical mutation orchestration and
recovery before enabling real personal data; then browser/device durability and
protected export/recovery proofs. Keep unfinished Daily Planning and V2.7 separate.
