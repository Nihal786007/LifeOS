# LifeOS Personal founder rehearsal

After engineering prepares the Personal build, double-click
**Launch LifeOS Personal.cmd**. Keep its window open during the first visit.
Use `http://127.0.0.1:5196/personal/` in the same browser profile when you return.
The hostname and port identify a separate local storage origin from V1.31.
Another browser, profile, origin or device starts with its own storage.

Engineering preparation uses the existing locked dependencies and
`npx --no-install vite build --config vite.personal.config.ts` in this
worktree. The launcher serves that prepared build on loopback. If the port
is taken, stop the prior launcher or investigate the owner of that port
before continuing. Keep the same origin instead of choosing a new port.

## Install LifeOS

Open Settings → **Install and use offline**. Wait for **Offline app files
are ready** before testing with the launcher closed. In Chrome or Edge use
the available Install button, address-bar shortcut or browser menu. Safari
on iPhone and iPad offers Share → Add to Home Screen when available.
Installation availability varies by browser. The install icon is a LifeOS
monogram in its existing navy and cyan palette.

The worker and manifest use `/personal/` scope. The Personal build is served
under that path. Keep the authenticated app and demo on separate origins.

## Reopen and update safely

After Settings reports the offline files are ready, close LifeOS and stop
the launcher for an offline reopening test. Launch the installed app or
open the exact saved address in the same browser profile. First visits,
partially installed shells and evicted caches require the original launcher
or hosting address. If LifeOS reports missing app files, reconnect and reopen
the same address. Keep your browser site data.

Use **Check for update** while the launcher can serve the new build. LifeOS
downloads and verifies the complete new shell while the current version
stays open. Save edits and pause or finish Focus, then close every LifeOS
tab and app window before reopening. A refresh alone can retain the old
worker. LifeOS never automatically reloads or takes over an open window.
If a window closes with Focus still running, use the existing duration review
on return. Wait for acknowledgement before closing a save in progress.

The worker compares SHA-256 digests for all emitted runtime files, including
lazy chunks, before it can activate. An interrupted or mixed build leaves
the previous worker in place. Installation checks local database versions
without opening or migrating them. This release allows same-schema updates
only. The Personal workspace opener also rejects schema upgrades if a
browser bypasses the worker on a network reload. Offline installation
fails safely when a browser cannot enumerate its databases. For a future
incompatible release, prepare and test a separate
migration and restore path. App-cache cleanup never deletes IndexedDB data.
Retaining an older shell cache is not a user-facing rollback. Keep the
previous verified artifact and a protected workspace backup before updating.

## Windows browser evidence

Build the Personal artifact, then run
`node scripts/browser/run-personal-pilot.mjs "<absolute path to Chrome or Edge>"`.
The runner serves a synthetic test at `http://127.0.0.1:5296/personal/`
in a disposable profile. Chrome 158.0.8127.88 and Edge 158.0.4370.33 on
Windows 10.0.26300 passed browser-tab cold reopening after their original
process exited and the loopback listener stopped. The cache held all 13
required shell files. The service worker supplied Analytics, Reviews and
Focus on their first offline visit. The tests reopened Planning, saved a new goal offline,
verified 1,425 History-derived XP, and checked protected backup, candidate
activation and exact original-workspace preservation.

A mixed-digest build and an incompatible schema both left the prior shell
active. A valid version waited while a save and two LifeOS windows were
open. It applied after the windows closed, then reopened offline with the
new version and the exact saved records. A simulated IndexedDB-open failure
showed the error and recovered with those records unchanged. Separate worker
tests cover interrupted precaching and missing cached files. Brief
instrumentation of a repeat Edge restore verified a successful retry after
earlier generic verification failures. The test runner now waits for the
form to be idle and reselects the same file before the correct-password
attempt. No production diagnostics were added.

Both browser runs reported zero external page requests and uncaught
exceptions. Browser installability checks reported no errors. The headless
interfaces did not expose the native install command, so installed
standalone startup is unverified. Safari, physical mobile devices and the
founder's manual walkthrough were not run.

### Responsive and performance results

At 320, 390, 430, 768, 1024 and 1366 px, verify Planning and Settings
navigation and page overflow, Light/Dark/System, and Goal dialog fit.
The runner uses actual Tab, Shift+Tab and Escape keys to check focus
containment and restoration. At mobile widths it checks a 44 px menu
button and effectively disabled transitions under reduced motion.

The initial entry JavaScript fell from about 1.24 MB to 698 kB raw
(313 kB to 170 kB gzip) by deferring Analytics, Reviews and Focus.
Charts account for a separate 354 kB lazy chunk. Initial JS and CSS total
about 804 kB raw, 184 kB gzip. The complete verified shell contains about
1.36 MB and remains cached for offline routes. The larger entry still
causes Vite's chunk-size warning. Representative cold-start samples in
the final disposable profiles were 163 ms in Chrome and 185 ms in Edge. The
browser estimated about 4.46 MB of origin storage including synthetic
workspace data and cache. These are single-machine measurements.

## Release preparation

Build the Personal artifact and run `node scripts/verify-personal-pwa.mjs`
before handing it to anyone. Keep the verified output together. It includes
the static shell, icons, manifest, worker and per-file SHA-256 inventory.
The inventory also identifies the shell generation and workspace schema.
For a future approved distribution, record the source commit, release
version and artifact SHA-256. Archive the verified static files under
`personal/` so an HTTPS server can serve them without Node. A ZIP alone
does not install the app by double-clicking its HTML.

Prefer a dedicated, stable HTTPS origin with `/personal/` reserved for
this build. Serve the worker and HTML with revalidation, the manifest as
`application/manifest+json`, and hashed JS and CSS as immutable assets.
Publish releases atomically and preserve the prior assets long enough for
open clients. Verify headers, caching, installability and offline reopen on
the intended host before sharing a link. A GitHub Pages project-path site
cannot use this exact absolute-path artifact unless it serves its files at
`/personal/`; a dedicated HTTPS site can. GitHub Releases can accompany
the install address with a versioned ZIP and checksums after approval.
[GitHub Pages HTTPS](https://docs.github.com/en/pages/getting-started-with-github-pages/securing-your-github-pages-site-with-https)
· [GitHub Releases](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases)

Changing the host, port, browser profile or device creates a separate
workspace location. To move voluntarily, export a protected backup from
the original address, verify it on the intended device, and explicitly
open the restored workspace. Calendar, cloud sync, account management and
hosted ATLAS chat are outside Personal Mode.

### Licensing before distribution

The tracked repository has no root license. Recommend MIT for the original
LifeOS source if the owner chooses permissive reuse and confirms contributor
rights. Decide contribution ownership and policy before accepting external
changes. For redistribution, include the actual dependency notices and
attribution for the shipped versions. The emitted JavaScript package audit
found MIT, ISC, and combined MIT/ISC metadata. The React Icons wrapper is MIT
and the Font Awesome 6 icons carry separate CC BY 4.0 attribution obligations.
The Personal build ships no font files or external web fonts. Its new PNGs
use a source-drawn monogram and the existing palette. Package metadata is
preliminary evidence and the aggregate notice is still a release gate.
[Licensing a repository](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/licensing-a-repository)
· [React Icons licenses](https://github.com/react-icons/react-icons#icons)

## Next ATLAS checkpoint

Keep the existing Daily Planning composer, priority engine, risk and drift
engine, Task relationship engine, Habit logic and permission-bound action
adapters. Start the next sprint with a deterministic, read-only day-planning
contract. Accept explicit available windows and time zone, fixed commitments,
duration ranges and confidence, flexible tasks, deadlines, dependencies,
preferences, and hard versus soft constraints. Keep unknown capacity and
durations visible. Detect overcommitment before offering feasible alternatives.
Explain deadline and dependency tradeoffs and let the user correct inputs.

Recompute proposals from changed constraints without modifying the user's day.
Later, ask for approval on an exact adjustment and route it through the
existing permission, fingerprint, adapter and outcome boundaries. Local
preference learning should have a review and clear path, with no hosted model
requirement. Keep fixed commitments separate from inferred preferences and
leave the current morning brief available when scheduling inputs are incomplete.

## Rehearse with disposable data

1. Select **Start fresh**. Create a fictional education goal with a target date.
2. In Planning, open its workspace, plan a month and add a Weekly Focus.
3. Add a few related Tasks and a disposable Habit. Open the ATLAS brief and expand a recommendation's evidence.
4. Complete one Task. Start Focus on another Task, end the session and review the duration before saving.
5. Open Settings. Download a protected backup using a rehearsal password you can retrieve.
6. Inspect the file with the correct password. Open the verified workspace and check Planning, Tasks and History-derived XP.
7. In Settings, choose **Return to previous workspace**, confirm, then verify the original.
8. Report any confusing step with the page, browser, screen size and expected result. Keep passwords, backups and private records out of issue reports.

This is a founder-operated rehearsal. Use fictional records until real-data
use is separately approved. Clearing site data can erase local workspaces.
The protected download is encrypted. The active workspace is ordinary
browser storage. Keep a separate backup copy and retain its password.
