# Engineering case study · LifeOS GENESIS

**Nihal Arfain Ahmed · Independent software engineering project**

[Try the interactive GENESIS demo](https://lifeos-genesis.pages.dev/). The public demo runs a disposable student workspace in memory, with no account or external integrations. It is separate from the certified Windows package described in this case study.

## From a plan to a verifiable record

The central design problem was keeping progress truthful when users reschedule a task, pause a focus session, or revise a plan. React and TypeScript screens consume domain state through contexts. Trusted engines own writes and validate requests against canonical records. Typed repositories persist the workspace in browser-local IndexedDB. Related local writes use transactions where the operation requires them. The calendar and analytics read recorded evidence, keeping scheduled blocks, completed tasks, habit check-ins, and focus time distinct.

```mermaid
flowchart LR
    UI[React screens and context] --> D[Domain engines and validation]
    D --> R[Typed workspace repositories]
    R --> I[(Profile-local IndexedDB)]
    I --> E[Canonical evidence for Calendar and Analytics]
    E --> A[Deterministic ATLAS planning]
    A --> Q[Review proposed change]
    Q -->|Explicit approval| D
```

Planning links goals to monthly outcomes, weekly focus, and canonical tasks. ATLAS reads local task, priority, timing, and availability information. It surfaces gaps in that information, generates reviewable suggestions, and can propose changes to the remaining day without rewriting completed work. Provider-neutral and permission-checking foundations separate potential model output from trusted action authority. GENESIS Preview uses local deterministic guidance and keeps hosted providers, microphone, and speech disabled.

## Offline installation, updates, and recovery

The PWA caches versioned app files separately from workspace data. It checks the release inventory and allows a pending update to wait for existing app windows to close. The installed Windows rehearsal uncovered an environment issue at a long Chrome profile path. The test recovered the synthetic profile using a shorter path before checking installation and update again. That finding is scoped to the rehearsal setup.

```mermaid
flowchart LR
    M[Release manifest and file digests] --> C[Verified service-worker cache]
    C --> P[Installed or browser app]
    W[Local workspace] --> B[Passphrase-protected export]
    B --> V[Verify archive and inspect restore]
    V --> S[Separate workspace]
```

Protected backups are encrypted locally with AES-256-GCM using a passphrase-derived key. Ordinary active workspace storage is profile-local and unencrypted by LifeOS. A compatible backup can be inspected before activation in a separate workspace, preserving the original. Browser resets or storage eviction can remove active data, so recovery depends on a retained export and passphrase.

## Graphics and audio

AURA X layers procedural WebGL graphics over a local wallpaper and supports a static or reduced-motion presentation. Appearance controls belong to the workspace and are independent of planning data. RESONANCE provides optional offline audio, disabled by default. The original arrangements and synthesized layers use documented CC0 instrument recordings. Dependency and asset notices were reconciled for RC3 delivery.

## Verification and scope

| Evidence | What it establishes |
| --- | --- |
| Source `b13af321bfa6162f1029a48c7a8685f20825282a` | Exact local GENESIS RC3 source checkpoint |
| 81 files matched byte for byte | Reproducibility of the frozen RC3 Preview package |
| 1,475 tests passed | Local RC2 regression baseline, comprising 1,409 deterministic and 66 supplemental tests |
| 19 tests passed | Focused RC3 changes, zero skipped |
| Isolated Windows Chrome certification | Install, update, cold offline launch, persistence, uninstall, reinstall, and protected backup recovery with synthetic records |
| Private HTTPS | Restricted placeholder infrastructure is configured. Tablet access and rejection tests and physical Android and iOS certification remain pending. |

The earlier public V2.6 demo and Sentinel hosted checks are separate milestones. Their results do not constitute hosted CI for GENESIS RC3. The reviewed Windows evidence supports the isolated Windows Chrome setup. GENESIS packages, private pilot addresses, and local evidence files are outside this public portfolio.

[Public V2.6 hosted checks](https://github.com/Nihal786007/LifeOS/actions/runs/40636971361) · [Earlier Sentinel hosted checks](https://github.com/Nihal786007/LifeOS/actions/runs/45835420146) · [GENESIS portfolio](genesis-showcase.md)
