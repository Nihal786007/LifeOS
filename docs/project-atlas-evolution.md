# Project ATLAS Evolution

Open **ATLAS brief** in LifeOS Personal. Use **Rolling plan and preferences**
to confirm availability for an upcoming day, compare a smaller budget, or
review recommendations. The existing daily plan remains available without
opening the rolling planner.

## Confirm time and preferences

- Each day needs its own available minutes or confirmed time windows. Add
  fixed commitments, protected activities, or events you confirmed yourself.
  Days without availability stay visibly unplanned. The timeline moves
  forward in the device time zone. A future confirmation can be used once
  its date becomes today in the rolling view.
- Try a different task order before deciding whether to remember it.
  **Remember shorter work first** explicitly enables the preference.
  You can disable it, enable it again or remove it. Only explicit confirmation
  saves a preference. Existing
  break, buffer and effort preferences remain editable in the daily plan.
- Open individual days and review the work left open. For a confirmed
  future date, **What if this day has less time?** shows changes in
  allocations and any newly pressured deadlines without saving the scenario.
- ATLAS summarizes deadline pressure, unresolved prerequisites, conflicting
  time, and habit estimates. Similar findings are grouped by issue.
  Dismissal applies to the open rolling view. The view reevaluates while it
  is open, without background notifications. Goal coverage counts known
  linked tasks allocated by a recorded deadline and calls out uncovered work.

## Review a supported adjustment

The first supported Personal action is setting one incomplete Task’s
priority to Low, Medium or High. The preview identifies the task by its
canonical ID and title and shows its existing and proposed priorities.
Nothing executes until you explicitly approve. Cancel discards the preview.
Prepare the change again when the task revision changes or the five-minute
review window expires. If the UI cannot confirm the save, inspect the Task
before attempting another change.

The proposal uses the existing ATLAS parser, permission engine, approval
fingerprint, executor, and attempt-bound receipts. The Personal adapter
accepts only the approved priority field and exact task. IndexedDB checks the
workspace, task state and snapshot revision in the same transaction that
writes the one row. The result is confirmed after native commit and carries
local-persistence assurance. The reviewed revision cannot apply twice.
Existing task-update semantics leave deadlines, links, completion,
Execution History and XP alone. The reviewed outcome is per view; there is
no automatic retry, durable action log or cross-device execution claim.
Whole-plan application, due-date changes, automatic priority changes and
changes to protected commitments remain manual.

## Design boundaries

The rolling engine consumes the existing canonical life snapshot, applies
the same Prime daily constraint scheduler up to seven times, and advances
dependencies only after a full assignment. The shared Priority, Habit,
Risk and relationship engines continue to ground the day view. The existing
general Memory and pattern tools remain separate from this typed, explicit
scheduling preference. No unstructured memory, external feed or capture
becomes an executable instruction.

A rolling plan is bounded and greedy. It can leave otherwise assignable work
open. It allocates dated tasks only through their recorded due dates. A
confirmed linked appointment reserves time. Dependencies require full
allocation or a verified completion.
Split work is currently split within a day. It must fit as a whole on one
day before the rolling planner can use it as a prerequisite. Clock windows
on ambiguous local days are withheld. Dates without confirmed time remain
unknown. Goal coverage is advisory and based on the recorded scope.

Future capacities and explicit ordering use optional fields in the same
workspace-scoped, revisioned Prime planning record. Protected backups
restore those fields into a separate candidate with a remapped owner.
Existing Prime backups without these fields are accepted. IndexedDB layout
and schema version are unchanged. Evolution planning records need a
compatible build when restoring an exported backup.

## Reproduction

```powershell
node --experimental-strip-types --experimental-specifier-resolution=node --test tests/atlas/atlasEvolution.test.ts tests/data/atlasEvolutionActions.test.ts
node --expose-gc scripts/benchmark-atlas-prime.mjs
npx --no-install vite build --config vite.personal.config.ts --outDir <isolated-folder>/dist-personal
node scripts/verify-personal-pwa.mjs --build=<isolated-folder>/dist-personal
node scripts/browser/run-personal-pilot.mjs <browser-exe> <screenshots-dir> --evolution --build=<isolated-folder>/dist-personal --port=5321
npx --no-install vite preview --config vite.personal.config.ts --outDir <isolated-folder>/dist-personal --host 127.0.0.1 --port 5325 --strictPort
```

## Performance verification

The 500-task fixture was run seven days with distinct confirmed capacity.
Prime's daily planner allocated 14 whole tasks. The rolling pass allocated
31, left 469 open, and identified 32 dated tasks without an allocation by
their deadline. The benchmark checked capacity accounting, timed overlap,
protected time, deadline compliance, and ordering of prerequisites and found
no violations. The rolling report repeated deterministically.

| Measurement | Prime or daily reference | Evolution |
|---|---:|---:|
| Initial JS, including preloads, gzip | 180,536 bytes | 181,302 bytes |
| Offline shell | 1,501,475 bytes / 26 files | 1,547,460 bytes / 29 files |
| Scheduler, median / p95 (100 iterations) | 5.57 / 7.35 ms, single day in the same run | 21.77 / 28.29 ms, seven days |
| Retained output heap estimate | 32,304 bytes, daily | 681,310 bytes, rolling |

The confirmed future days added 547 bytes to the fixture inputs. The complete
rolling result serialized to 1,445,849 bytes for this benchmark and is
derived in memory. Saved workspace data include the inputs. The heap estimate
uses Node with forced garbage collection, retains 32 results, and excludes the
shared fixture. It is an estimate, subject to runtime variance. Prime's prior
reported daily median of 8.55 ms was measured in an earlier run.

| Offline cold startup | Frozen Prime median (range) | Evolution median (range) |
|---|---:|---:|
| Chrome | 1,225 ms (535–1,344) | 1,311 ms (526–1,391) |
| Edge | 615 ms (588–635) | 645 ms (599–1,466) |

Seven launches per build and browser used the same disposable profile
harness and a stopped server. The Evolution timing series preceded the final
narrow-screen layout adjustment within the lazy rolling view. The dashboard
readiness ranges overlap. The median increased in both browsers on this run. Each build opened five
IndexedDB connections and both showed zero rolling, Prime view or connector
requests before dashboard readiness. Evolution had one additional shared
chunk. The causes of the startup differences remain uncertain.

## Release evidence

The final artifact passed both Chrome and Edge pilots using synthetic
workspaces. At 390, 768 and 1,366 px the rolling view and its date control
passed layout checks. Two-frame viewport settling took 19–30 ms in Chrome and
21–32 ms in Edge. Offline approval under repeated clicks saved one
canonical priority only. Cancellation, temporary comparisons, preferences
and recommendations left other canonical records unchanged. The fixture
verified protected restore, workspace switching, reopening the rolling
planner with the server stopped, and a simulated compatible shell update
with saved planning inputs, wallpaper and widgets intact. No external
requests or uncaught exceptions were observed.

1,287 deterministic tests, 27 demo tests, 29 theme tests, and 10 scanner
tests passed with no skipped tests. TypeScript, both native Deno checks,
ESLint, the three builds, Personal PWA verification, source and client
security scans, and whitespace checks passed. Hosted CI did not run.
Native standalone install, physical devices, screen readers, a
founder-operated recovery rehearsal and device-level frame-time profiling
remain release checks. Provider eligibility and third-party notices also
remain open. Actionlint was unavailable in the local environment.
