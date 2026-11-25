# Project Signature

Signature gives LifeOS Personal an opening sequence, a shared glass control treatment, and clearer interaction feedback. It starts from ATLAS Evolution at `348cc0a1fec2f109047fe1564f37c04c1565d0ce`.

## Opening and appearance

The original LifeOS icon and wordmark anchor four beats. A light pulse wakes the stage, two rails converge, the mark comes into focus, and the stage fades over the real application. CSS animates opacity and transforms. The film code and styles load on demand, and the existing Personal service worker includes both files in its verified offline shell. The sequence is silent.

The first automatic opening lasts 4.2 seconds. Repeat launches use a 1.05-second sequence. Settings → Appearance Studio offers Full, Short, and Off, plus Replay. Save Appearance persists the choice. Skip and Escape dismiss the stage. Reduced motion suppresses autoplay and replaces manual replay with a still. Input elsewhere dismisses or suppresses decorative playback, and the stage leaves workspace controls available while it runs.

Playback waits for startup readiness. On an existing workspace, automatic playback also waits for the lazy Dashboard to render and paint before doing decorative work. An ongoing Focus session or an unavailable Focus check suppresses the film. Workspace switching and recovery controls retain their existing behavior. Page changes animate the content and keep navigation in place.

The opening choice and first-launch marker belong to this browser. They use the existing appearance database, independent of any workspace. Protected workspace archives keep their existing scope and exclude device appearance preferences, playback history, and wallpaper. A compatible install update retains that browser's appearance data.

## Controls and navigation

Signature applies Personal styling to the existing buttons, navigation, dialog, fields, and progress controls. Primary and destructive actions retain distinct colors and disabled controls retain their semantics. Hover and press feedback work with solid surfaces and with wallpaper. The current theme, user-selected accent, independently adjustable card and sidebar opacity, wallpaper positioning, and light/dark settings continue to come from Appearance Studio.

The sidebar reuses the LifeOS icon and real navigation. The desktop compact view keeps the icons and accessible names and shows visual labels on hover or keyboard focus when the viewport has room. Mobile keeps the existing drawer, keyboard containment and focus return. Dashboard widget reorder motion follows the keyed items and uses the existing Earlier and Later controls. Saving the arrangement still goes through the same layout repository.

Task and habit completion cues follow new entries from the current workspace's durable local history. Historical entries are baselined on subscription, and a matching saved reversal clears the cue. The existing Task status already provides the screen-reader announcement. The visual layer never awards XP or changes canonical state. The existing Task, Habits, Planning, Focus, Capture, Analytics, Reviews, and recovery flows still own their behavior.

ATLAS uses a single decorative emblem across navigation, the dashboard widget, the morning brief and reviewed task changes. The working state animates briefly during actual work. The approval cue comes from a prepared preview, and the confirmation cue requires the existing local-persistence receipt. Text carries the meaning of each state independently of color. Voice interactions remain outside this checkpoint.

## Asset and dependency review

The existing Personal PWA icon is the only opening image. New artwork uses repository CSS, the existing typography and palette, and browser animation APIs. This checkpoint adds no bundled music, fonts, video, package dependencies, or third-party artwork. The repository license and asset files are unchanged. The motion and control choices follow [Vercel's Web Interface Guidelines](https://vercel.com/design/guidelines#animations) and [MDN's reduced-motion guidance](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@media/prefers-reduced-motion).

## Local verification

Build and preview Personal on a separate loopback origin. The build output directory must be named `dist-personal`.

```powershell
npx --no-install vite build --config vite.personal.config.ts
node scripts/verify-personal-pwa.mjs
npx --no-install vite preview --config vite.personal.config.ts --host 127.0.0.1 --port 5335 --strictPort
```

Open [the Signature preview](http://127.0.0.1:5335/personal/). Use a disposable browser profile for synthetic workspace checks. The Chromium pilot can capture actual compositor frames of the opening, controls, and completion. Pass an evidence directory outside this repository.

```powershell
node scripts/browser/run-personal-pilot.mjs "<Chromium executable>" "<evidence directory>" --build=dist-personal --port=5341 --signature --evolution
```

The CI workflow requires 1,293 deterministic tests, including six Signature preference, playback policy, and storage tests. It retains the existing demo, theme, scanner, and zero-skips gates.

### Browser coverage

| Area | Verification |
| --- | --- |
| Dashboard and appearance | Empty and populated views, saved wallpaper and accents, glass hover and press, compact navigation, and reload |
| Planning, Tasks and Habits | Goal dialog Escape and focus return, goal-to-task relationships, saved completion feedback, Task reopening and Habit reversal |
| Focus and Captures | Active Focus suppresses the opening after an offline update, session recovery, and keyboard containment and focus restoration in Quick Capture |
| ATLAS | Daily and rolling plans, explicit preference learning, and one exact reviewed priority change without a History or XP side effect |
| Nexus and Horizon | Widget layout changes and cross-window protection, plus controlled connector consent, revocation and recovery checks |
| Offline and recovery | Cached film, browser-tab reopen with the server stopped, protected backup and restore, workspace switching, and rejection of invalid updates |

The browser pilots use synthetic data in disposable Chromium profiles. They exercise 320–1920px layouts, touch emulation, Light and Dark themes, keyboard navigation, and reduced motion. Headless browsers provide evidence of frame intervals and browser-side resource costs. Physical phone, native installed-app launch, assistive-technology interoperability, and hardware compositing remain outside the verified scope. Hosted CI was not run.

### Startup measurement

Each sample restarted Chrome against the installed offline shell with the loopback server stopped. DOM readiness means Capture inbox and Edit dashboard are present. The paint proxy adds two animation-frame callbacks. There were seven samples per mode.

| Mode | Median DOM readiness | Median two-frame proxy | Median script / style + layout | Median JS heap |
| --- | ---: | ---: | ---: | ---: |
| Frozen Evolution | 580 ms | 633 ms | 99 / 68 ms | 2.77 MB |
| Signature with opening Off | 563 ms | 1,532 ms | 101 / 77 ms | 3.00 MB |
| Signature with Automatic opening | 535 ms | 611 ms | 102 / 76 ms | 2.98 MB |

An early Signature build requested film resources before the paint proxy in five of seven launches. The corrected build requested them before the proxy in zero of seven. All three modes loaded six initial scripts in every sample. The longest gap after Evolution's DOM readiness was 972 ms, and the gap reached 1,291 ms with Signature Off. These gaps account for the high cold-start observations in this headless run. They do not establish a physical-device startup time or an advantage for autoplay over Off.

Initial JavaScript, including preloads, grew from 181,302 to 183,119 gzip bytes. The offline shell grew from 1,547,460 bytes in 29 files to 1,567,376 bytes in 31 files. The two lazy film files total 5,171 bytes raw and 2,027 gzip bytes. The icon was already in the shell.
