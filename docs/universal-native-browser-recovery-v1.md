# V1.30 native browser backup and recovery

The disposable pilot ran on headless Chrome 158.0.8127.88 on Windows
10.0.26300. The final run used http://127.0.0.1:52292 and a fresh
browser profile. The temporary browser download and import files contain
synthetic data only. The server binds to loopback and uses CSP connect-src none.
Operations also run with Chromium network emulation set to offline.

```powershell
node scripts/browser/run-local-reliability.mjs 'C:\Program Files\Google\Chrome\Application\chrome.exe'
```

| Scenario | Method | Expected and observed result |
| --- | --- | --- |
| Blocked upgrade | Keep a native v3 connection open, attempt v4, release it and retry | Blocked first, then v4 opens with the original Task |
| Competing tabs | Two tabs load the same Task revision, then write in sequence | Second write conflicts, and a reopened tab reads the first write |
| Native rollback | Abort Focus after the native History add request succeeds | Active session remains, no History entry or receipt |
| Lost acknowledgement | Throw after the native Focus transaction completes, then close the tab and reload | One committed zero-XP event and one read-only receipt |
| Offline Task and Habit | Competing real tabs execute both commands | One event per successful operation, correct ledger-derived XP, isolated workspace B |
| Explicit Goal execution | Complete a linked Goal offline and send the same command again | Descendant Task completes, standalone Task is unchanged, one Goal event, repeat recovers receipt |
| Focus interface and suspension | Mount the actual local Focus view through canonical providers, freeze and resume its Chromium page, then review duration | Uncertain elapsed time is flagged, and one confirmed second is accepted without cloud or AI |
| Download and import | Click actual download, read the downloaded file, submit a damaged copy and then the original through a file input | File matches the source snapshot, damaged file rejects, valid file yields a distinct candidate |
| Reopen and compare | Close the import tab. Open candidate and source through native IndexedDB in a fresh tab | Candidate retains Tasks, completed Goal, Habit completion, Focus/History and XP. The source snapshot is identical and imported receipts do not acquire execution authority |

The browser transport is local Chromium DevTools. The legacy cloud database
factory is replaced with a throwing test stub, so use of it would fail the
pilot. The production bundle and public demo use their established entrypoints.
The rollback scenario is an injected native abort. The lost acknowledgement is
injected after commit. This run does not certify abrupt process termination,
physical power loss, eviction, Safari, or mobile devices. Only the Goal parent
example ran in Chrome. Monthly and Weekly cases are covered by deterministic
tests. No hosted CI run occurred.

## V1.30 changed-file inventory

Paths relative to the isolated worktree:

```text
.github/workflows/ci.yml
docs/universal-native-browser-recovery-v1.md
docs/universal-workspace-archive-v1.md
scripts/browser/local-reliability-page.ts
scripts/browser/run-local-reliability.mjs
src/App.tsx
src/context/PlanningExecutionContext.tsx
src/context/PlanningStateContext.tsx
src/data/local/indexedDBCanonicalRepositories.ts
src/data/local/localFocusSession.ts
src/data/local/localTaskExecution.ts
src/data/local/localWorkspaceDatabase.ts
src/data/planning/asyncPlanningRepository.ts
src/data/recovery/restoreWorkspaceCandidate.ts
src/data/recovery/workspaceArchive.ts
src/data/tasks/taskExecutionBoundary.ts
src/focus/FocusHistory.tsx
src/focus/FocusHistoryView.tsx
src/focus/FocusMode.tsx
src/focus/LocalFocusApplication.tsx
src/focus/focusAudit.ts
tests/data/localParentExecution.test.ts
tests/data/localWorkspaceArchive.test.ts
tests/data/localWorkspaceRestore.test.ts
tests/focus/focusInsights.test.ts
tests/workspace/localExecutionMounted.test.ts
tests/workspace/localFocusUi.test.ts
```
