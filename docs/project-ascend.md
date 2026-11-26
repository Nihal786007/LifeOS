# Project Ascend

Ascend starts from ECHO commit `2eca68b0196c5e9dbdced8093dbf1494f8c93f3f`. Its Signature parent is `9df0aa95e702ce1aa3300a23a701bf130fab1aa8`. Personal Mode remains account-free, local-first and separate from the authenticated application.

## Appearance and portability

Settings → Appearance Studio Pro previews a manually selected six-digit HEX accent in the real application. LifeOS saves the selected color and derives a readable accent for the active palette. The card tint follows that accent. Semantic warning, success and destructive colors have their own roles. Wallpaper keeps its Cover, Contain, zoom and positioning controls. Button sheen, surface tint, card and sidebar opacity, blur, brightness and dimness are separately adjustable. High Readability restores stronger surfaces. Reduced motion and the cinematic opening use their existing controls.

The protected workspace archive contains domain data. Wallpaper, appearance and ECHO device preferences stay outside it. Export an appearance profile separately to transfer sliders, accent and up to two supported wallpaper images. The JSON file is unencrypted and can contain private image pixels. Import validates it into a preview and waits for Save Appearance. Re-select Light, Dark or System as needed on the destination. Transfer only files and images you intend to share.

## ECHO readiness

Typed commands, readable briefings and reviewed proposals remain available with audio unavailable. Settings reports when the browser supplies no voice compatible with the saved language and voice choice. Voice playback requires the browser to report `localService === true`. Push-to-talk requires confirmed on-device recognition and leaves the recognized command for review. No language pack was installed in this checkpoint. [Web Speech API specification](https://webaudio.github.io/web-speech-api/)

For a human playback check, open a disposable Personal workspace, choose a reported local voice, turn ECHO on, click Test Voice, listen for the sample and use Stop Speaking. To test recognition separately, authorize the language-pack download if the browser requires one, then try a harmless typed-equivalent command with push-to-talk and confirm its text before submitting. The operating-system voice inventory and browser voice inventory can differ. A future native wrapper could evaluate Windows SpeechSynthesizer or Apple AVSpeechSynthesizer with separate privacy and architecture review. [Windows SpeechSynthesizer](https://learn.microsoft.com/en-us/uwp/api/windows.media.speechsynthesis.speechsynthesizer), [Apple speech synthesis](https://developer.apple.com/documentation/avfoundation/speech-synthesis)

## Package and approve a release

Build from a reviewed clean commit with the CI Node version and locked dependencies. Update the version and release notes in `personal-app/pwa/personalVersion.ts`. Use fresh destination directories outside the checkout.

```powershell
npm ci --ignore-scripts
node scripts/prepare-personal-release.mjs stable C:/LifeOS-releases/1.33.0-stable
node scripts/prepare-personal-release.mjs preview C:/LifeOS-releases/1.33.0-preview
```

Each output contains the verified `dist-personal` directory, a `site` directory ready for static hosting and `checksums.json` for the exact bytes in `site`. Review both channels and verify a clean repeat build before approval. Keep the source commit, package, checksums and last known good package together. CI verifies both builds with existing read-only permissions. Publication requires separate approval.

Serve only the selected `site` directory. Stable and opted-in Preview require separate, long-lived HTTPS origins. For isolated local review, serve the matching `dist-personal` through the existing browser pilot or Vite Personal preview on a fresh loopback port. Keep launcher, Stable and Preview origins distinct. Storage belongs to the browser profile and origin, including the port. URL fragments and different paths alone cannot isolate workspaces.

The installation panel shows the running version, cached build, the verified waiting release and its notes. On a compatible update, assets are verified and cached together before the new worker can wait. The existing worker continues serving open windows. Finish saving, finish or pause Focus, close every tab and app window using that origin, then reopen. There is no forced activation. A damaged asset, incompatible schema or different cached channel blocks installation. The current workspace remains separate from the cache. Keep an independently verified backup and a copy of the previous release. A retained offline cache is not a user-selectable rollback, and serving an older bundle cannot reverse a database schema change. Future schema upgrades require a separately verified recovery procedure.

For later static hosting, prefer two dedicated Cloudflare Pages Direct Upload projects, one per channel, with fixed HTTPS URLs. This preserves a deliberate publish step without automatic Git deployment, deployment credentials in CI, or a server process. Cloudflare documents Free limits of 20,000 files and 25 MiB per asset. Check account eligibility, terms, traffic limits and current retention before accepting terms or creating either project. Retain approved rollback packages locally and verify deployed bytes, headers and worker scope after any separately authorized upload. The existing university demo project is separate. [Cloudflare Pages limits](https://developers.cloudflare.com/pages/platform/limits/)

## Founder migration rehearsal

1. Keep the existing localhost installation open only for a separately approved migration. First rehearse with disposable records and a fresh browser profile at two distinct origins.
2. Export a protected workspace archive using a unique password and store it separately from that password. Export an appearance profile separately if desired. Keep the source installation and original backup.
3. At the new Stable origin, first verify HTTPS, the release identity, offline readiness and an empty workspace. Inspect the protected backup, review the candidate inventory, then explicitly open the restored workspace. Compare representative records, linked planning, History-derived XP and Focus state before using it.
4. Import the appearance profile, review it and save it. Set your theme and ECHO preferences independently. Check reload, offline reopen and the new origin's installation using synthetic data before using this procedure with actual data.
5. Keep the old origin intact. If a candidate fails inspection or verification, stop there. Switching origins does not synchronize changes back to the old workspace.

For a native install test in an ordinary browser profile created for testing, use Chrome or Edge's Install control. Confirm a separate app window using the browser's standalone display mode, close every window, stop the local test server and reopen through the operating system. On mobile, repeat on actual hardware over the separately approved HTTPS origin. Use VoiceOver or Narrator for actual screen-reader checks. Browser viewport and headless results certify only the tested browser behavior.

## Publication prerequisites

Stable and Preview disable Horizon's external requests and show a paused-source state. Existing local configuration and cached data stay in place. Open-Meteo Free access is limited to non-commercial use with attribution and rate limits of under 10,000 calls per day, 5,000 per hour and 600 per minute. Confirm distribution eligibility and attribution before enabling it. NASA's media guidance distinguishes NASA material, protected marks and third-party work. Confirm feed terms, request policy and permitted fields with the provider before enabling public RSS ingestion. [Open-Meteo terms](https://open-meteo.com/en/terms), [NASA media guidance](https://www.nasa.gov/nasa-brand-center/images-and-media/)

The repository declares no root license. The Personal shell uses installed system fonts, existing icons and procedural cinematic effects. The package contains its three app-icon images. Before distribution, confirm icon and bundled-asset provenance, including the underlying icon sets used via React Icons, and assemble notices for shipped dependencies and assets with their licenses. User-uploaded wallpapers and disposable visual evidence belong outside release artifacts. This checkpoint leaves licensing decisions with the founder.

Horizon backup inspection failed on the frozen ECHO build during one browser rehearsal. An instrumented run validated the completed synthetic download independently, restored it and returned to the original workspace. Because the failure and success occurred in different runs, they do not establish the original cause. Keep the intermittent result open until the exact failing file-read, archive-verification or candidate-preparation step can be captured in one run.

## Local evidence and remaining limits

- ECHO's measured release baseline was 184,376 bytes of initial gzip JavaScript and a 1,596,306-byte offline shell. Ascend Stable measures 185,258 bytes and 1,587,011 bytes, respectively. Seven desktop Chromium cold starts measured a 510 ms median for Dashboard DOM readiness (499–526 ms), versus ECHO's 542 ms median. Ascend's two-frame observations ranged from 548 to 1,484 ms. These samples do not establish physical-device or compositor performance.
- The synthetic appearance profile carried the exact wallpaper digest across separate loopback origins. The protected archive carried domain records separately, and the first origin retained its own data. Bright, dark, busy and minimal wallpaper samples exercised the real application shell. Keyboard and size checks used desktop Chromium with viewport emulation.
- The browser speech adapter selected a voice that explicitly reported local service and observed both start and end in Chrome and Edge. Chrome first reported no local voice during its initial enumeration. Edge initially reported five local voices. Audible output and live microphone input remain pending. Chrome reported an available download for on-device recognition and Edge reported recognition unavailable.
- The browser test protocol did not expose native PWA installation on this host. The offline reopening evidence is from browser tabs. Physical-phone, assistive-technology and live HTTPS release checks remain separate gates. Hosted CI was not run.
