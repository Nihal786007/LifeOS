# Internal LifeOS Personal V1.31

Build the isolated entrypoint with `npx --no-install vite build --config vite.personal.config.ts`.
Use the matching `vite preview` configuration on loopback for the built app.
The content security policy blocks network connections. The normal entrypoint
and authenticated provider path remain separate.

The IndexedDB selection database stores a versioned selector, an active UUID,
a pending creation reservation, a previous UUID and a monotonic revision.
Canonical records remain in the established database for the selected UUID.
On first run the selector has no active workspace. An explicit Start fresh
reserves one UUID and a distinct creation ticket in an atomic selector write.
Competing tabs converge on that reservation. The canonical database records
the ticket at creation. Startup can verify and finish that exact reservation
after interruption. An incompatible or missing selected database fails closed.
Unregistered candidate databases are never discovered or adopted automatically.
Closing connections changes no records and deletes no databases.

Personal Mode renders the shared application shell, Dashboard, Planning,
Tasks, Habits, Analytics, Reviews, Capture and Focus components with the eight
canonical local ports. Profile name and occupation save to the canonical
profile. Theme is a device preference. Reviews use the existing read-only
summary without authenticated Reality Mirror settings. Calendar, Decisions,
account operations, sync, and model chat are unavailable here.

The Personal build resolves authenticated-only hooks to disconnected bindings
and refuses cloud SDKs, authentication and hosted provider modules in the
bundle. The legacy implicit database factory throws in this composition. The
authenticated entrypoint keeps its normal environment and readiness gate.
The Personal dashboard uses the deterministic ATLAS package with no provider.

## Protected portable archive

The default download encrypts the complete V1.30 archive in a version 1 JSON
envelope. Web Crypto derives a non-extractable AES-256 key with PBKDF2
HMAC-SHA-256, 600,000 iterations, and a fresh 16-byte random salt. AES-GCM uses
a fresh 12-byte random nonce and a 128-bit tag. The format ID, version,
algorithm identifiers, iteration count, salt and nonce are authenticated
as additional data. The work factor follows the
[OWASP PBKDF2-SHA256 baseline](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).

The exact supported parameters, file size and encoded lengths are checked
before derivation. The inner archive retains its 16 MiB limit and validation.
Passwords accept Unicode and require 12 characters, bounded to 1024 UTF-8
bytes. Passwords and encryption keys are never persisted, logged or sent.
Abort suppresses output after asynchronous work, since Web Crypto itself
does not offer cancellation. JavaScript strings cannot be reliably wiped.
The user needs the password to recover the file. This protection applies
to the portable file. The active IndexedDB workspace remains browser data.

## Restore and selection

Restore uses a protected file by default. A user may explicitly select the
legacy plaintext reader. Candidate verification produces an in-memory handle
bound to the selector revision the user reviewed. Only a live handle can
activate that candidate. Activation waits for queued writes in the departing
tab, reopens the candidate using its exact database, and changes the selector
in one compare-and-swap transaction. The previous workspace stays saved and
returning performs the same revision and readiness checks.

Reload either sees the old committed selector or the new one. It never mounts
an incomplete candidate. Unconfirmed candidates remain separate and are not
auto-adopted after reload. Other open tabs use a broadcast hint and foreground
checks to reload the committed selector and retire their old providers. An old
tab can finish a write in its old database. It cannot gain authority in the new
one. This is not a cross-database transaction. Restored running/paused Focus
sessions review uncertain time, and archived receipts do not replay.

## ATLAS morning brief

The Personal brief reuses the read-only Daily Planning composer and the
existing priority, risk, habit and relationship engines. It ranks active
tasks and explains planning links, overdue work and habit signals using the
committed local records. Refresh recomputes that evidence without a model,
external network access or changes to Tasks, History or XP. The brief does
not estimate free time, schedule actions or create approval proposals. The
authenticated ATLAS action and approval paths remain separate.

## Native browser pilot

From this worktree, build the Personal entrypoint and run
`node scripts/browser/run-personal-pilot.mjs "<absolute path to Chromium>"`.
The runner serves the built files on loopback, opens a fresh disposable
Chromium profile and removes that profile after closing the browser. It uses
synthetic data and reads IndexedDB through read-only transactions for
verification. Account-free startup, linked goal/month/week/task creation, a
habit and the ATLAS brief are exercised through the real interface.

Chrome 158.0.8127.88 on Windows 10.0.26300 recorded a confirmed zero-XP
Focus session and a separate trusted task completion while the loaded app
was offline. Analytics agreed with the persisted History total of 1,425 XP.
The protected download rejected the wrong password, and the correct
password produced a separate candidate before activation. Relaunch
preserved the selection, canonical records and derived XP. Returning
preserved the original workspace, including a profile update after export.
There were zero external page requests, browser security errors or
uncaught exceptions in the passing run.

At 390, 768 and 1366 pixels the runner checked navigation, Light/Dark/System
selection, Planning and Settings page overflow, and Goal dialog width.
Actual Tab, Shift+Tab and Escape input verified containment, cancellation
and focus return. The storage failure test injects a selector-open error in
the disposable browser and verifies the error UI and unchanged data after
reopening. It simulates storage failure. Interruption of a selector write is
covered separately by deterministic tests. The Chrome pilot uses viewport
emulation and a loaded app with offline transport. Safari, physical mobile
devices, offline cold startup and process termination during a write
remain unverified.
