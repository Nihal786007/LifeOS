# LifeOS

**An offline-first personal operating system by Nihal Arfain Ahmed.** I built LifeOS to connect long-term goals with the work I can do today, and to understand how my time and effort compare with my plans. I developed the project independently with AI assistance during implementation, testing, and documentation.

**[Try the interactive GENESIS demo](https://lifeos-genesis.pages.dev/)** · [Explore GENESIS 2.0 Preview](docs/genesis-showcase.md) · [Read the engineering case study](docs/genesis-engineering.md)

## Latest certified checkpoint · GENESIS

LifeOS Personal **2.0.0-rc.3** brings planning, execution, reflection, and ATLAS guidance into an installable local-first workspace. Its supported Windows Chrome rehearsal passed installation, update, cold offline startup, persistence, uninstall, reinstall, and protected backup recovery using invented records. The [case study](docs/genesis-engineering.md) records an 81-file reproducible package, 1,475 passing tests for the RC2 baseline, and 19 focused RC3 tests. The private HTTPS placeholder is configured. Physical mobile certification remains pending.

ATLAS was inspired by the idea of a JARVIS-like personal assistant. GENESIS implements deterministic planning guidance, text briefings, and user-reviewed day changes. Voice conversations, advanced AI reasoning, broader memory, external connectors, and Digital Twin or Life Simulation remain research directions. GENESIS Personal source and packages remain in controlled testing. Explore the GENESIS interface in an interactive demo with a fictional student workspace. No account is needed. Changes reset on reload or with **Reset demo**. The [earlier V2.6 demo](https://lifeos-real-demo.pages.dev/) remains available as a fallback.

[![GENESIS dashboard showing a synthetic robotics task and reading habit](docs/images/genesis/dashboard.png)](docs/genesis-showcase.md#genesis-screenshots)

## Earlier public demo and authenticated application

A personal operating system for planning, execution, reflection, and intelligent life management.

**Plan what matters. Focus on it. See where your attention actually went. Improve the next week.**

LifeOS connects goals, tasks, habits, focus sessions, reviews, and external calendar context in one responsive web application. Its intelligence is grounded in trusted application state; proposed actions stay behind explicit approval.

A personal engineering project by **Nihal Arfain Ahmed**, focused on domain-driven application design, account isolation, and evidence-based assistance.

## [Earlier V2.6 interactive demo](https://lifeos-real-demo.pages.dev/)

Explore **five genuine interactive modules: Dashboard, Planning, Tasks, Habits 2.0 and Focus Mode** anonymously—no sign-in required. The V2.6 demo reuses original LifeOS components and trusted engines, rather than recreating the interface.

| Public demo module | What you can try |
| --- | --- |
| Dashboard | See task, habit, progress and XP summaries respond to your interactions. |
| Planning & Tasks | Create Life Goals → Monthly Outcomes → Weekly Focuses → linked Tasks. Complete and uncomplete Tasks, update progress and execution history, and calculate XP through the trusted execution pipeline. Repeated completion does not award duplicate XP. |
| Habits 2.0 | Create habits with scheduled weekdays; complete and uncomplete them; inspect weekly/monthly history and derived streaks; archive and restore them. Dashboard summaries update. Habit completion does not award XP. |
| Focus Mode | Start from a Task, pause/resume, track pause-aware duration, then end and confirm. Keep the Task open or complete it separately. Focus evidence stays in synthetic, memory-only history. |

**Fictional, in-memory data:** a full reload resets all synthetic changes, history and XP. No account or backend connection is required.

**Demo limits:** no authenticated account persistence, live Supabase/PowerSync synchronization, live ATLAS conversations or hosted AI, real Google Calendar connection, account-only Focus History explorer, or working Quick Capture. Reviews, Reality Mirror and Analytics are not available as complete interactive modules. There is no native mobile app. Unsupported controls explain their limits; this is the published V2.6 scope, not a preview of completed V2.7/V2.8 features.

**The broader application is separate:** the implemented experiences below describe the authenticated LifeOS project; future work is identified in the roadmap. LifeOS aims to connect goals, planning, execution, habits, focus, recorded attention, reviews, analytics, decision support and ATLAS assistance—not just task tracking.

[Demo source branch](https://github.com/Nihal786007/LifeOS/tree/feat/real-demo-focus-habits-v26) · [Deployed commit](https://github.com/Nihal786007/LifeOS/commit/7447c377ddbe249af7d730cd1026c6799a0da62c) · [Verified hosted CI](https://github.com/Nihal786007/LifeOS/actions/runs/40636971361)

[Product](#what-works-today) · [Architecture](ARCHITECTURE.md) · [Setup](docs/SETUP.md) · [Roadmap](ROADMAP.md)

![Daily Command Center in light mode](docs/images/lifeos-dashboard-light.jpg)

*Full authenticated application: primary focus, trusted daily summaries, calendar context, and quick navigation.*

## What works today

| Area | Implemented experience |
| --- | --- |
| Planning & execution | Life Goals → Monthly Outcomes → Weekly Focus → Tasks; personal planning; execution history and ledger-derived XP. |
| Focus | Task-linked Focus Mode, pause-aware timestamps, reload recovery, and a separate choice to complete the task. |
| Habits & reflection | Scheduled habits, completion history, derived streaks; factual Daily, Weekly, and Monthly Reviews. |
| Reality Mirror | User-declared priorities compared with recorded Focus durations; weekly balance and expandable evidence. |
| ATLAS | Deterministic Daily Brief, priorities, risks and signals; grounded questions; explicit Memory; permissioned action proposals. |
| Calendar | Canonical task dates plus separate Google events; OAuth reads and explicitly approved event creation. |
| System | Supabase Auth, account-scoped PowerSync persistence, offline/reconnect foundations, notifications, captures, Light / Dark / System appearance. |

### See the interface

Real light-mode captures of the authenticated application's empty workspace, not populated demo data. All images are 992 × 640 crops excluding account/profile chrome.

<details>
<summary>Focus Mode — entry state</summary>

![Focus Mode waiting for an active task](docs/images/lifeos-focus-mode-light.jpg)

Focus starts from an active task. This is the no-task state, not a fabricated running session.

</details>

<details>
<summary>Reality Mirror — setup state</summary>

![Reality Mirror setup and recorded attention](docs/images/lifeos-reality-mirror-light.jpg)

Recorded focus is not a claim about every hour of someone's life.

</details>

<details>
<summary>Calendar — Google Calendar integration</summary>

![Calendar with separate Google context](docs/images/lifeos-calendar-google-light.jpg)

External events remain separate from canonical Tasks. The visible day has no events.

</details>

<details>
<summary>Ask ATLAS — grounded interaction</summary>

![Ask ATLAS with deterministic brief](docs/images/lifeos-ask-atlas-light.jpg)

Deterministic summaries need no language model. Natural-language answers need a configured provider.

</details>

## Why LifeOS is different

- **Canonical domain ownership.** Trusted engines and repository boundaries own behavior and persistence; React consumes their state.
- **Attention, not just checkboxes.** Reality Mirror compares intended priorities with recorded Focus time, with explicit coverage limitations.
- **Evidence before commentary.** ATLAS builds a deterministic Fact Core and reconstructs citations from validated references. Models never become factual authority.
- **Approval before action.** Untrusted candidates pass schema, reference, and permission checks before a proposal can be approved and executed.
- **No hidden connector mutations.** Reading Google events does not create Tasks or award XP. Writes require exact approval. Mock messaging and finance remain simulations.

## Architecture at a glance

```text
React UI → domain contexts → trusted mutation/execution engines
                              ↓
                       typed repositories
                              ↓
                  per-user PowerSync database
                              ↕
                   Supabase Postgres + RLS

Canonical state → reasoning context → deterministic Fact Core
                                       ↓
                        provider commentary + references
                                       ↓
                            strict validation
                                       ↓
                        deterministic answer + citations
```

Actions use a separate permission → proposal → explicit approval → trusted executor path. Memory is contextual and non-citable. Hosted Gemini, Qwen, and Mistral adapters exist, but comparison and production selection are unfinished. Hosted AI is not required for deterministic functionality.

See [architecture and safety boundaries](ARCHITECTURE.md).

## Google Calendar security

Authorization Code + PKCE, exact redirect allowlisting, server-side token exchange/refresh, and encrypted token storage protect the connection. Read scopes and event-creation permission are separate. Writes require an approved exact payload and duplicate-prevention bookkeeping. Google events stay separate from Tasks; credentials and tokens stay out of browser configuration.

## Technology

| Layer | Stack |
| --- | --- |
| Frontend | React 19, TypeScript 6, Vite 8 |
| Presentation | Tailwind CSS 4, semantic tokens, Framer Motion, Recharts |
| State | Context-based domain providers and pure engines |
| Auth / backend | Supabase Auth, Postgres RLS, Edge Functions |
| Database / sync | PowerSync Web, account-scoped SQLite databases |
| Tests | Node test runner, separate TypeScript test project, fake storage/transport |

## Run locally

Use Node.js 24 and npm:

```sh
npm install
npm run dev
```

**The normal app is authentication-gated.** Opening a workspace requires configured Supabase Auth and PowerSync infrastructure. Without those prerequisites you can build and run deterministic tests. The public demo is a separate, isolated build from the [demo source branch](https://github.com/Nihal786007/LifeOS/tree/feat/real-demo-focus-habits-v26); it does not bypass the normal app's authentication.

See [setup](docs/SETUP.md) for client configuration, backend prerequisites, and optional Google Calendar / ATLAS setup. Never put server secrets in `VITE_*`.

## Quality and verification

Deterministic coverage spans intelligence, permissions, connectors, planning, habits, execution/XP, persistence, account isolation, focus, reviews, and notifications.

The [verified V2.6 hosted CI run](https://github.com/Nihal786007/LifeOS/actions/runs/40636971361) passed **952 existing deterministic tests, 27 demo integration tests, and 10 security-scanner self-tests**, with zero failures, cancellations or skips. Application/test/demo TypeScript, native Deno checks, normal/demo builds, focused lint, and static source/bundle security and isolation scans also passed.

Separate live HTTPS/browser verification exercised all five modules at **390, 768 and 1366 px in Light and Dark**, including keyboard dialog behavior, Focus timing, Habit history, planning/task execution, and reset-on-reload. These checks apply to the [published release commit](https://github.com/Nihal786007/LifeOS/commit/7447c377ddbe249af7d730cd1026c6799a0da62c); automated tests, static scans and browser checks provide different evidence. They are not formal security certification or proof of every backend, device or assistive technology.

```sh
npx tsc -p tests/tsconfig.json --noEmit
npm run test:atlas
npm run test:hosted-atlas
npm run test:google-calendar
npm run test:focus
npm run test:reality-mirror
npm run build
```

Additional suites are in [package.json](package.json). Live infrastructure tests are separate from offline verification. Focused lint does not imply repository-wide lint debt is resolved.

## Status and direction

LifeOS is a personal project under active development. Data correctness, understandable UX, and explicit authority boundaries take priority over feature speed.

Richer reviews/focus insights, additional connectors, hosted ATLAS after provider selection, voice, and mobile packaging are **planned**, not shipping capabilities. See the [roadmap](ROADMAP.md).

For contributions, open a focused proposal first. Preserve domain ownership, add deterministic coverage, and never submit credentials or private screenshots. No license is currently declared; repository visibility alone does not establish usage rights.
