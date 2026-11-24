# V1.29 native IndexedDB reliability pilot

Run from the worktree with locked dependencies installed:

```powershell
node scripts/browser/run-local-reliability.mjs 'C:\Program Files\Google\Chrome\Application\chrome.exe'
```

Browser evidence: Chrome 158.0.8127.88, Windows build 10.0.26300, headless.
The final run used http://127.0.0.1:60758 and a newly generated temporary
Chromium profile. The page uses the real browser IndexedDB implementation and
the actual local repository factory. No fake-indexeddb, authenticated startup
or public application route participates.

| Test | Method | Expected and observed result |
| --- | --- | --- |
| Create and upgrade | Seed a synthetic v3 database in Chrome, hold the native connection open while opening the application database, release and retry | Upgrade reported blocked, then reached v4 with the original Task retained |
| Two-tab conflict | Load the same Task snapshot in independent tabs, commit one edit, then submit the other | First write saved and second returned revision-conflict. A newly opened tab read the winner |
| Precommit interruption | Abort the native Focus transaction in the History request's success listener | Session remained running, History stayed empty and no receipt existed |
| Lost acknowledgement | Let native Focus finalization complete, throw at the acknowledgement boundary, close the original tab and reload the other tab | Client saw unknown, reload showed one zero-XP event with the reviewed 60,000 ms, zero active sessions and one receipt discoverable read-only |
| Concurrent Habit and Task commands | Competing tabs submit each command while CDP network emulation reports offline | One Task commit and one recovered Task receipt. One Habit commit and one conflict or current-state no-op. A single canonical event per completion and one ledger-derived Task award |
| Workspace isolation | Read a second synthetic database via the same local factory | Zero Tasks, History events and Focus receipts in the second workspace |
| Network confinement | Random-port loopback server, CSP connect-src none, browser background network restrictions | Local operations completed offline, and the harness received only the page, script and favicon requests |

The synthetic acknowledgement loss and request-success abort exercise real
native transaction behavior. They do not simulate abrupt browser process
termination during a write, physical power failure, eviction or quota pressure.
The pilot does not certify Safari, iPhone, Android, authenticated services,
Focus UI integration, or explicit parent execution. Its own source is served
only by the test runner. No generated browser profile is part of Git.
