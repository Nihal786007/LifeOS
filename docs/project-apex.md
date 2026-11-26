# Project Apex release candidate

Apex starts from Ascend `68793db97226d70eaaee8715fadef1fc5354d2cf` on `feat/lifeos-premium-experience-v1`. The proposed Personal release is **1.34.0-rc.1**, with workspace schema 4 and protected archive format 1. Both release packages reproduced from clean source commit `2f77dd4b9d2065c41b20d876f263c67f4ec996a6`.

## Release gates

| Severity | Gate | Evidence and status |
| --- | --- | --- |
| High | Backup file readability | The frozen ECHO run previously failed with a generic inspection message. Fresh frozen ECHO and Ascend runs succeeded. Apex subsequently caught an Edge failure at browser file read, before decryption or candidate preparation. The complete causal relationship to the original ECHO incident remains open. |
| High | Mobile and assistive-technology coverage | The founder installed the isolated app and reopened it offline from Windows Start in a standalone window. Mobile and tablet hardware and assistive-technology workflows remain pending. |
| High | Distribution approval and notices | An inventory and draft notices are available for review. Approve the rights and final packaged notices before any distribution. The repository has no declared root license. |
| Medium | Voice coverage | The founder heard the local test phrase and verified that spoken task and habit counts matched the displayed synthetic briefing. Live microphone certification remains pending. Stable and Preview enforce text-only ECHO, including when existing browser settings opt in to audio. |
| Medium | Hosted release checks | Build, source and workflow checks ran locally. Hosted CI and live HTTPS behavior require separate approval. |
| Deferred | Horizon provider eligibility | The Stable and Preview bundles ship an inert connector frame and display the paused-source state. Local fixture tests retain the existing connector architecture and make no live provider calls. |

## Recovery contract and investigation

Export takes an IndexedDB read transaction across supported datasets, validates the snapshot and checksum, then encrypts the archive with AES-GCM. User-visible download initiation and Chromium download completion are separate events. Inspection now distinguishes unreadable files, unsupported or unverifiable archives, candidate preparation errors, and selection changes. It reports fixed messages and no backup contents, passwords or raw errors.

The browser rehearsal captures the download-completed event, reads the completed file independently, decrypts and validates the archive, and compares the exact selected file digest in Chromium. It inspects and opens the new candidate separately, then returns and compares the exact original records. Negative cases cover the wrong password, truncated bytes, ciphertext changes, unsupported versions, injected file-read failure, and injected candidate quota failure. Candidate writes stay in an unpublished workspace and are verified before activation.

The original frozen ECHO failure remains open. Independent reads and repeated successful inspections establish what happened in those runs. An Edge failure in Apex established that a valid file on disk can still fail to read through the browser input. A separate repeat-test issue arose from Chromium reusing the same download filename. The harness now uses one directory per backup and requires the browser's completed event before selection. Continue to record whether any future failure reaches file read, archive verification, or candidate preparation.

Only committed data belongs in a backup. Finish saving across all open windows before exporting. The protected archive contains the supported workspace records and dashboard images. Wallpaper and appearance need their own unencrypted profile. The archive excludes connector response caches, restores connector configuration with the connections disabled, rebuilds workspace ownership and derives XP from History. Standard installation keeps data in its browser origin. Browser data can be lost through eviction, explicit deletion, profile loss or a device failure. Keep independently tested protected backups and retain the password separately.

### Recovery and update evidence

- The completion-aware Apex Horizon run restored five independent candidates per browser in Chrome and Edge. Both rejected six bad inputs and injected faults each, while preserving source records. Chrome's recovery phase completed before a separate mocked-weather check failed. The full Edge Horizon run passed.
- The frozen ECHO fixture also produced a protected format-1 archive. The current restoration code opened it into two independently verified IndexedDB candidates. The separately tested Nexus run covered a saved widget photo and two-window editing. The Stable run separately covered ATLAS inputs and the appearance transfer.
- The exact frozen Ascend Stable package updated to exact Apex Stable. The update waited with two tabs and a pending Profile save, and the new release reopened offline with the same workspace and recovered Focus. Corrupt hashes and incompatible schema were rejected in the same rehearsal.

### Local package evidence

| Channel | Build identifier |
| --- | --- |
| Stable | `d9a743c2daf17cdbbc95a600ef4d45116c3242e12569967ad74a863bc7be36d6` |
| Preview | `be882718906d2ab4e18740e020950c36c1689bdf9fce10587373aa1886e65d4e` |

The per-file checksums cover 38 files per static site, including headers, manifest, worker and assets. Clean-commit rebuilds reproduced both channels. SHA-256 of the Stable checksum inventory is `8cc587b2f61127b4b9854a0710fab89f8910c17263f550a26c83afae8a1b7bc0`. Preview is `ce970e89aaeca1c6cf873ae7b78d8f036b004579e625560c3edff54948fb5e08`. Audible pilot evidence and mock scheduler tests are separate. The pilot keeps microphone use off.

The local regression suites passed 1,310 deterministic tests, 27 demo tests, 29 theme tests and 10 scanner tests with zero skips. The 23 focused recovery and appearance tests are part of the deterministic suite. TypeScript, both Deno checks, all three builds, repository lint, whitespace, workflow YAML, PWA integrity and source and bundle scans passed. Actionlint was unavailable.

Stable measures 185,345 bytes of initial gzip JavaScript and 1,587,673 bytes of offline assets, increases of 87 and 662 bytes over Ascend. Across seven headless Chrome samples, Dashboard DOM readiness was 442–479 ms with a 459 ms median (Ascend 510 ms). Readiness including two frames had a 931 ms median. Heap at readiness was 3.01–3.08 MB. In the separately run cinematic check, the 95th-percentile frame interval was 17 ms and the maximum was 616.5 ms. Chromium scheduling and contention affect these measurements. They do not establish compositor, scrolling or physical-device performance.

## Platform and accessibility evidence

| Platform | Evidence | Pending |
| --- | --- | --- |
| Windows, Chrome and Edge | Desktop browser flows, offline cold reopen, keyboard focus and reduced-motion checks, and emulated viewports from 320 to 1920 pixels | Narrator or NVDA and real-device compositor measurement |
| Windows installed PWA | Founder reported a standalone Windows Start launch. With the exact loopback server confirmed stopped, Windows Start reopened the app, Planning, ATLAS brief and Settings. | Installed-app update and broader physical-device certification |
| Android phones and tablets | Desktop viewport emulation only | Physical device, install, cold reopen and TalkBack |
| iPhone and iPad | Desktop viewport emulation only | Physical Safari, Add to Home Screen, cold reopen and VoiceOver |
| macOS and other platforms | Untested | Separate browser and accessibility review |

The desktop pilot covers Dashboard, Planning, Tasks, Habits, Focus, Captures, Analytics, Reviews, ATLAS and Settings. It uses bright, dark, minimal and busy wallpapers, then checks appearance persistence, keyboard navigation, dialog Escape and focus return. Review in-device readability before making broad claims about contrast over arbitrary images.

**Decision.** GO for isolated founder testing with synthetic data. NO-GO for actual founder data migration, private beta distribution and public Stable release.

## Founder pilot

Use a new, unsigned-in Chrome or Edge profile on this computer. Keep every experiment in that profile and use invented records.

1. Open [Apex Stable pilot](http://127.0.0.1:5410/personal/), choose **Start fresh**, and let the first opening play. Try Skip, then use the browser's Install option. Open LifeOS through the Windows launcher and check its icon and standalone window.
2. In Planning, create a goal with one linked task. Add a standalone task and a habit, complete one activity, then read the ATLAS plan. In Dashboard, add a widget and move it with the keyboard controls. In Settings, upload a disposable wallpaper, choose a HEX accent and adjust tint.
3. Wait until saved changes settle. In Settings, download a protected backup and wait until the browser says the download is finished. Export an appearance profile separately. Inspect the exact backup, compare the inventory, choose **Open restored workspace**, and confirm representative tasks, habits and History. Import the appearance profile into its preview and save it. Choose **Return to previous workspace** and confirm the original.
4. Once Settings confirms offline files are ready, close all pilot windows. Stop the pilot server with the operator, then launch from Windows. Check the wallpaper, open Planning and ATLAS, and verify any paused synthetic Focus session. Restore the loopback server for further testing.
5. For a manual update rehearsal, keep the same test origin and profile and coordinate the switch from the frozen Ascend Stable build to Apex Stable with the operator. With a second pilot window open, check for updates in Settings and wait for the Apex notes. Save changes and pause or finish Focus. Close both pilot windows, reopen from Windows and confirm the new version and original test data.
6. For the separate listening experiment, open [the local audio pilot](http://127.0.0.1:5411/personal/) in the test profile. Create synthetic tasks and habits, enable voice in Settings, save, and listen to **Test voice** and the spoken briefing. Compare the spoken counts with the workspace, then try Stop, Mute and quiet hours. Keep the microphone off until a separate test is authorized. The typed interface works in both release packages.

For accessibility certification, use Narrator or your usual screen reader in the test profile. Check the navigation labels, modal focus return, keyboard widget arrangement, form errors, completion announcements, ATLAS responses and opening Skip. Record the browser, device, assistive technology and any failing step.

## Provider and distribution boundaries

Open-Meteo Free access is non-commercial and requires CC BY 4.0 attribution. The current published limits are fewer than 10,000 requests a day, 5,000 an hour and 600 a minute. NASA publishes RSS sources, and its media guidance distinguishes NASA content, protected marks and third-party works. LifeOS needs confirmed feed usage terms, attribution and rate policy before enabling public use. [Open-Meteo terms](https://open-meteo.com/en/terms) · [NASA feeds](https://www.nasa.gov/rss-feeds/) · [NASA media guidelines](https://www.nasa.gov/nasa-brand-center/images-and-media/)

The package inventory covers each lockfile entry and the production renderer's emitted JavaScript packages, plus compiled Tailwind CSS, the Font Awesome 5 and 6 icon sets, and app assets. There are no web-font files, prerecorded cinematic media or user wallpapers in the package. Review the original app icon provenance and retain the dependency licenses, nested Victory Vendor notices and Font Awesome attribution. The MIT license is a candidate for founder-owned source if the founder wants permissive reuse and confirms contributor rights. This checkpoint makes no license decision. [React Icons licenses](https://github.com/react-icons/react-icons#icons) · [Font Awesome Free license](https://fontawesome.com/license/free) · [GitHub licensing guide](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/licensing-a-repository)

Keep the two release channels on independent, long-lived HTTPS origins if deployment is separately approved. Prefer staged Direct Uploads to avoid automatic deployment from Git. Keep the prior approved artifact and verify the served hashes, headers and worker scope in each origin. The existing university demo remains separate. [Ascend release runbook](./project-ascend.md) · [Cloudflare Pages limits](https://developers.cloudflare.com/pages/platform/limits/)

## Hosted CI procedure

The current workflow has read-only contents permission and pinned actions. It does not recognize this feature branch on push and does not expose manual dispatch. After separate approval, add only `feat/lifeos-premium-experience-v1` to the push allowlist in a reviewed CI-only commit. Push only that branch and record the candidate's exact source tree and the hosted run's tested commit. Require green test counts, both Deno checks, all builds, whitespace, security and packaged-channel checks before considering publication.
