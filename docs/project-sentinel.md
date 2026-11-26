# Project Sentinel release candidate

Sentinel starts from Apex evidence commit `d41c1272173fb5e57ac5ced97fbf626326083200`. Version **1.34.0-rc.2** retains protected backup format 1, workspace schema 4, and the frozen Apex RC1 artifacts.

## Blocker register

| Gate | Status |
| --- | --- |
| Historical backup file-read failure | Open cause. Apex located the Edge failure before verification. Sentinel reproduced a separate file removal failure and fixed unbounded reads and stale inspection handling. |
| Installed RC1 → RC2 update | Founder verified standalone update waiting and activation from Windows Start with the invented task intact. With the listener confirmed stopped, RC2 reopened from Windows Start with the task and Planning, ATLAS brief and Settings available. Detailed pending-save, Focus, appearance and workspace checks ran separately in the browser harness. |
| Android, iPhone and tablets | Actual hardware, touch, responsive layout, backup recovery and installed offline launch remain pending. |
| Accessibility | Windows Narrator announced the Restore a backup heading, file and password fields, Inspect backup, and the ATLAS dialog title. The founder confirmed Escape returned focus. Widget reordering, completion and error announcements, cinematic dismissal and cross-platform screen-reader coverage still need human checks. |
| Voice | Founder confirmed audible synthetic briefing and accurate counts during Apex. Stable and Preview retain text-only ATLAS. Live microphone recognition remains pending. |
| Distribution rights and provider eligibility | Frozen packages exclude live Horizon requests. Final notice inclusion, app-art provenance, repository licensing decision and provider activation approval remain open. |
| Public HTTPS and hosted CI | Separate authorization required. Hosted CI was not run. |

## Recovery changes and evidence

Backup inspection reads the selected file once with an abortable browser reader and a 15-second file-read deadline. The returned byte count must match the selected file. A read failure clears the input and asks the user to select the completed download again. Cancelling, choosing a different file, or leaving the workspace retires the operation. The candidate remains inaccessible until archive validation and preparation complete. Encryption, checksums, transactional restore and separate activation remain in the existing recovery architecture.

Both desktop browsers reported `NotFoundError` after the harness removed a selected disposable file. An injected browser read rejection reached the same recoverable message. This demonstrates two routes to the file-read stage. The historical Edge run lacks a browser exception or filesystem trace, so its underlying cause remains unknown. Companion deterministic tests prove full reads, short or failed reads, cancellation, late completion, and deadline expiry. No automatic file retry is performed.

| Test | Chrome 158.0.8127.88 | Edge 158.0.4370.33 |
| --- | --- | --- |
| Main stress run | 30/30 restored | 30/30 restored |
| Wrong password, truncation, changed ciphertext, unsupported version, injected read failure, injected candidate storage failure, removed file | 7/7 safe rejections | 7/7 safe rejections |
| Cancellation and replacement during a delayed read | 2/2 retired safely | 2/2 retired safely |
| Follow-up cross-window rehearsal | 2 restores and one stale inspection retired on workspace switch | 2 restores and one stale inspection retired on workspace switch |
| Unexpected recovery failures, invalid activations, and original-workspace changes | 0 in the completed recovery runs | 0 in the completed recovery runs |

The main runs used the real UI and a retained synthetic Horizon archive from frozen ECHO. Each cycle created a fresh download, waited for browser completion, compared selected bytes, and verified a separate candidate before explicit activation and return. Three enlarged protected archives per browser extended the tested range from 13,539 bytes to 1,411,603 bytes. The browser stress did not reach the 16 MiB plaintext format limit. The dedicated suite isolates recovery from two broad-run setup failures that occurred before recovery, one on waiting for a fixture update and one on a synthetic Planning draft. The separate exact-artifact update also passed.

Run the suite with `node scripts/browser/run-personal-pilot.mjs <browser> <evidence-directory> --build=<verified-dist-personal> --recovery-only --recovery-fixture=<synthetic-Horizon-archive> --recovery-cycles=30 --port=<unused-loopback-port>`. Use only the disposable fixture created by the earlier controlled Horizon run.

## Motion and physical devices

The controlled RC2 replay sampled Full and Short modes with glass off, bright high-opacity glass, busy low-opacity glass, blur, a custom accent and a screencast comparison. Seven animated conditions had 16.9–17.2 ms p95 intervals. The largest interval was 50 ms in the complete matrix. Reduced motion rendered the still without animations. An earlier partial comparison recorded a 1,000.1 ms no-glass interval with no observed long task. The original Apex 616.5 ms interval was not tied to a demonstrated cause. Scheduling remains a plausible factor. The complete matrix does not establish a physical-device compositor guarantee.

Windows installation and update evidence is founder-reported on the isolated standalone app. The desktop automation verifies Chrome and Edge browser behavior, including Focus and appearance. No Android, iPhone or tablet hardware was available for this checkpoint. Use a separately approved isolated HTTPS address for physical-device testing. Create one invented task and habit, try touch navigation and widget reordering, inspect the wallpaper and glass, export and restore a protected backup, then install and cold-launch offline.

For a Windows Narrator check, use **Windows+Ctrl+Enter** to start and stop it if the shortcut is enabled. Tab through Settings and Restore a backup. Listen for labels, a rejection announcement, and Cancel inspection feedback. Use the keyboard to open and close ATLAS Commands, reorder a widget, and dismiss the cinematic. Check that focus returns and completion messages are announced. Report each observed result separately from the browser snapshots. [Microsoft Narrator shortcuts](https://support.microsoft.com/en-us/accessibility/windows/narrator/appendix-b-narrator-keyboard-commands-and-touch-gestures)

## Speech and third-party material

Chrome's isolated local voice pilot reported a downloadable en-US on-device recognition language resource. Exact download size was not available from the official API documentation or the capability check. After separate approval, the supported path is the browser-controlled **Request local language pack** prompt, then per-site microphone permission and a push-to-talk test with visible transcript review. No package was installed and no live microphone input was captured. Keep output and recognition separately eligible for any future release. Output must use a browser voice explicitly marked local. Recognition must verify on-device availability and use push-to-talk. Both remain paused in the release packages. [Chrome on-device recognition](https://developer.chrome.com/blog/new-in-chrome-139/) · [Web Speech API](https://webaudio.github.io/web-speech-api/)

The 317-entry dependency inventory and 42 collected license and notice files from Apex remain intact. The local notice review packet demonstrates placement at `/personal/third-party-notices.txt` alongside the static package. Personal includes existing monogram PNGs, system fonts, repository-authored cinematic effects, and separately attributed Font Awesome SVG icon sets. There are no packaged font files, video, speech resources or user wallpaper assets. Confirm app-art rights, final notice inclusion, and whether to adopt MIT for founder-owned repository material before distribution. The root license and frozen package contents were not changed.

Open-Meteo Free requires non-commercial eligibility and CC BY 4.0 attribution. NASA feed enablement requires confirmed terms and attribution for the content to be distributed. Stable and Preview verify an inert connector frame and no external app requests in the recovery rehearsal. [Open-Meteo terms](https://open-meteo.com/en/terms) · [NASA RSS feeds](https://www.nasa.gov/rss-feeds/) · [NASA media guidance](https://www.nasa.gov/nasa-brand-center/images-and-media/)

## Installation, recovery and release gates

- Keep using the isolated Windows pilot at [127.0.0.1:5424](http://127.0.0.1:5424/personal/) in its own test browser profile with invented records. Allow an installation or update to finish before opening another build. Wait for offline readiness, close all windows at that address, and launch from Windows Start.
- For a protected recovery, wait for the download to finish. Select the exact file, enter its passphrase and inspect. If reading fails, select the completed file again. Open only the verified candidate and confirm Goals, Tasks and History before using it. Use Return to previous workspace to inspect the original.
- Transfer wallpaper and appearance separately using an Appearance Studio profile. Preview then save the imported settings in the isolated candidate. Keep the source workspace, protected file and password separately.
- **GO** for isolated synthetic founder testing. **NO-GO** for actual founder-data migration, private beta distribution and public Stable release. The open read-failure cause and incomplete release certification remain material.

## Local verification

The deterministic suite passed 1,314 tests, including four new file-reader checks. The separate demo, theme and scanner suites passed 27, 29 and 10 tests, respectively. The focused recovery and appearance run passed 27 tests. All ran without skips. All three builds, TypeScript, both Deno entry points, repository lint, whitespace, PWA integrity, source and bundle scans, and workflow YAML checks passed. Actionlint was unavailable.

Both frozen RC2 static packages reproduced their 38-file checksum inventories in independent builds. Checksum inventory SHA-256 is `8c561c96476dc4d251eca13cff84092eef849d0a20bae8463ef6de8b51a7f013` for Stable and `072f075637ac8f39ebe1c9cb4eb524664709c6161bb6f4f9b82b0aae26889af6` for Preview. Generated releases are outside Git. All 21 protected worktrees, both Apex checksum inventories, and the founder installation manifest matched their recorded baselines.
