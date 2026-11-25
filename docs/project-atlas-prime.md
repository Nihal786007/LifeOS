# Project ATLAS Prime

ATLAS Prime extends **ATLAS brief** in the offline Personal application.
Open the brief from the sidebar or the existing ATLAS dashboard widget.
Planning and Tasks also offer an expandable read-only summary.

## Plan today

1. Set the remaining minutes you can spend today, including time taken by
   the commitments you enter below. Alternatively, enter available clock
   windows. When both are supplied, the smaller budget applies.
2. Optionally add fixed appointments, protected time, or events you
   confirmed yourself. A commitment can represent a whole task or habit so
   it does not consume time twice. Enter any buffer and per-session breaks.
3. Pick a task or scheduled habit and give it an estimate or range. Indicate
   whether it can be split and add any recorded prerequisites.
4. Read the recommended plan and the reasons work was left open. Explore the
   shorter-first alternative, review goal feasibility, or compare a temporary
   scenario. Tasks, plans, habits, History, Focus records and XP stay as saved.

Day inputs apply to the entered date and device time zone. Clock windows on
a daylight-saving transition day are withheld. A minute-only budget produces
an ordered workload without inventing appointments. The intentional cutoff is
500 open activities for scheduling, up to 30 commitments, and 12 time windows.
Estimates, breaks and buffers can be reused on another date. A pending Focus
session has no inferred time remaining.

## Boundaries and evidence

The versioned life snapshot projects canonical goals, monthly outcomes,
weekly focuses, tasks, verified habit schedules and completion and Focus
evidence. It distinguishes confirmed inputs, estimates, derived advice,
missing inputs, stale reads and conflicting identities. The existing ATLAS
Priority Engine, Risk/Drift findings, Daily Plan, Habit Engine and
Task Relationship Engine supply grounding. The existing general Decisions
and Opportunity Cost engines remain available in their own domains. Those
engines compare supported choices and event evidence, while Prime compares
the allocation of one shared budget.

The bounded scheduler reserves explicit commitments and buffers first. It
serves due-today and overdue work first, propagates urgency to prerequisites,
and uses the existing canonical priorities to break ties. It reserves the
upper estimate, includes breaks after each session, and places only complete
allocations. In a timed plan, sessions also fit the user’s windows. A
confirmed time reservation prevents double allocation but does not certify
task completion for a dependent activity. Existing deadlines remain visible
even when overdue work can fit today. The planner is greedy. It can miss a
better arrangement, especially with fragmented windows and split work.

Goal feasibility is conditional on known linked work, saved deadlines and
today’s shared capacity. An unresolved dependency, no effort estimate or
missing milestone work is reported in the assessment. Past completions give
context without extrapolating future time or success probabilities.
Scenarios cover lower capacity, added urgent work, changed explicit
priorities, earlier deadlines, delayed work, different estimates and an
additional commitment. A scenario is temporary and starts from the current
baseline plan. It shows affected work, deadlines and goals.

Scheduled habits and manual reservations use the ordinary canonical
references. News, capture text, connector payloads, and saved countdowns
have no path into the planner. Prime adds no provider, action permission,
canonical write adapter or external request. The existing Personal CSP and
Horizon connector frame are unchanged.

## Local data and recovery

The Personal planning input repository writes one typed, versioned record
using the workspace identity and an optimistic revision. Reading a retired
or different workspace fails. Backups include this record when it exists,
validate its fields, and rebind it to the restored owner. Existing format-1
backups without planning inputs remain readable. The IndexedDB schema and
store layout are unchanged. Use a Prime-capable build to read backups that
contain Prime inputs. Older builds do not interpret this new optional dataset.

## Verification commands

```powershell
node --experimental-strip-types --experimental-specifier-resolution=node --test tests/atlas/atlasPrime.test.ts tests/data/atlasPrimePersistence.test.ts
node scripts/benchmark-atlas-prime.mjs
npx --no-install vite build --config vite.personal.config.ts --outDir <isolated-folder>/dist-personal
node scripts/verify-personal-pwa.mjs --build=<isolated-folder>/dist-personal
node scripts/browser/run-personal-pilot.mjs <browser-exe> <screenshots-dir> --prime --build=<isolated-folder>/dist-personal --port=5315
node scripts/browser/run-personal-pilot.mjs <browser-exe> --startup=7 --build=<isolated-folder>/dist-personal --port=5317
npx --no-install vite preview --config vite.personal.config.ts --outDir <isolated-folder>/dist-personal --host 127.0.0.1 --port 5319 --strictPort
```

The browser harness uses synthetic workspaces and disposable profiles. The
startup run restarts the browser with the server stopped after installing a
verified shell in that profile. It observes the rendered dashboard and edit
control, two animation frames, resource timing, long tasks, IndexedDB opens
and page metrics. The scheduler benchmark checks hard constraints and reports
duration distributions over 100 iterations and serialized result sizes.

## Local benchmark and release evidence

Seven offline cold navigations per browser and build used the same readiness
definition and disposable profiles. Each series ran without the other browser
pilot running. In the first comparison the historical Nexus-to-Horizon
slowdown did not repeat. In the second comparison Prime was faster at the
Chrome median and slower at the Edge median. Samples were variable, and these
are device-specific observations.

| Browser and comparison | Previous median (range) | Next median (range) |
|---|---:|---:|
| Chrome, Nexus → Horizon | 795 ms (559–869) | 683 ms (526–1,310) |
| Edge, Nexus → Horizon | 851 ms (537–1,016) | 627 ms (591–644) |
| Chrome, Horizon → Prime | 643 ms (525–1,392) | 595 ms (528–1,512) |
| Edge, Horizon → Prime | 620 ms (580–667) | 695 ms (626–1,323) |

No Prime view, scheduling chunk, connector view, transport or sandbox frame
loaded before dashboard readiness. Horizon and Prime each opened five
IndexedDB connections. In the refined series the median last open moved from
208 to 224 ms in Chrome and 220 to 246 ms in Edge. Median script execution
was 97 → 104 ms in Chrome and 105 → 105 ms in Edge. Prime had one additional
shared-context preload, and initial JavaScript including preloads went from
181,838 to 180,536 gzip bytes. The offline shell went from 1,457,392 bytes
and 22 files to 1,501,475 bytes and 26 files. Wider frame-time profiling and
repeat measurements on real devices remain release checks.

The 500-task fixture scheduled 14 tasks and left 486 open, using 483 of
485 available minutes, with zero observed hard-constraint violations.
Scheduler median and p95 were 8.55 and 17.11 ms over 100 iterations. Snapshot
projection was 0.49 and 3.28 ms. A comparison was 7.18 and 10.37 ms. The previous
priority/risk report alone was 9.11 and 15.05 ms. It ranks work and identifies
risk, while the new plan also checks fit. The versioned snapshot serialized
to 99,446 bytes and the complete schedule to 213,134 bytes. These quantify
payload size and do not measure retained browser heap.

Chrome and Edge passed the synthetic schedule, overload, alternative, goal,
what-if, workspace switching, protected restore, offline reopen and
compatible update checks. The plan was checked at 390, 768 and 1,366 px.
The viewport settling proxy took 18–25 ms in Chrome and 20–32 ms in Edge.
There were zero observed external requests in the test page.

Local results were 1,264 deterministic tests, 27 demo tests, 29 theme tests
and 10 scanner tests, with zero skips. TypeScript, both cached-only Deno
checks, ESLint, all three builds, PWA checks, security scans, and Git
whitespace checks passed. Hosted CI did not run. Actionlint was unavailable.
Browser-tab tests do not certify native installation, physical devices or
screen readers. A founder-operated recovery rehearsal, provider eligibility,
licensing and third-party notice review also remain release requirements.
