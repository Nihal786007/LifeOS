# Project Aurora

Aurora uses the verified V1.32 Personal release as its source. The inspected
Git refs, worktrees, tracked source and visible task summaries did not show an
Adaptive Intelligence V1.33 checkpoint. Aurora uses the existing deterministic
ATLAS contracts. The rehearsal uses the separate loopback test port and a
disposable profile.

## Design review

The synthetic baseline showed a hierarchy led by a five-number summary before
the task list. Cards, section labels and outlines had very similar emphasis.
The sidebar repeated an ATLAS link, used a first-run scroll area, and displayed
an author label regardless of workspace. Focus was a separate visual surface.
The design retains the premium theme's foreground, semantic colors, keyboard
outlines and control sizing. Personal-specific elevation, typography, layout
and motion extend those tokens within the Personal entrypoint.

The existing CSS, React, native dialog and browser media queries are sufficient
for this checkpoint. No component or animation dependency is required.
Readable wallpaper requires a tested contrast floor for ordinary text and
visible focus. [WCAG contrast guidance](https://www.w3.org/WAI/WCAG21/Understanding/contrast-minimum)

## Local appearance

Appearance belongs to this browser profile and origin. It uses one versioned
IndexedDB record separate from canonical workspace data. Wallpapers travel as
binary blobs. Image headers and dimensions are checked before decoding and the
browser re-encodes still images to a capped size. This removes original file
metadata. The browser can download the processed image for importing elsewhere.

Presets are original CSS gradients. The founder may import their own images.
No third-party wallpapers are bundled. Appearance changes preview in place and
require Save to persist. Standard Light/Dark/System selection uses the existing
theme setting. The archive format remains the existing workspace format with
no appearance records. Restoring a candidate shares this device's appearance,
and same-origin app updates keep it in its separate store.

The same fixed wallpaper sits behind every Personal page and Focus. Cover or
Contain, focal position and 100–175% zoom affect the wallpaper layer. Card and
sidebar opacity are separate, with readability limits. Uploading, removing or
resetting a wallpaper leaves the theme, accent and motion settings in place.
Download the processed wallpaper separately if you want to reuse it after
changing browsers or clearing site data. Importing that image does not restore
its previous crop, brightness or appearance settings.

## Preview the real Personal app

From the Aurora worktree, with the locked dependencies already installed:

```powershell
npx --no-install vite build --config vite.personal.config.ts
node scripts/verify-personal-pwa.mjs
npx --no-install vite preview --config vite.personal.config.ts --host 127.0.0.1 --port 5297 --strictPort
```

Open `http://127.0.0.1:5297/personal/` in a separate browser profile and
rehearse with fictional records. The founder's existing `5196` origin
uses a different site-data location. The browser test runner uses port
5296 and a disposable profile. It can save screenshots by receiving an
output directory after the browser executable path.

## Navigation and daily use

The Personal sidebar collapses on desktop and restores focus when its
mobile drawer closes. Ctrl+K or Cmd+K opens a keyboard-accessible palette
for the supported pages, Appearance and Quick Capture. The palette opens
existing flows. It has no record search or independent mutation adapter.
Today prioritizes the next trusted task, scheduled habits and real goal
relationships. The existing ATLAS priority model remains the source of
suggestions. Analytics waits for recorded activity to show statistics.
Focus uses the same wallpaper layer, shows the existing task relationship
and offers a path back to Tasks when nothing is eligible.
The mobile navigation drawer keeps background controls out of the keyboard
order. Quick Capture uses the shared modal for keyboard containment, Escape
and focus restoration. Its confirmation waits for the existing save path.
The weekly tracker exposes each habit and date to assistive technology.
ATLAS prompts for input when there is too little data to offer a useful brief.
After a Personal Focus session, task completion waits for a matching
committed receipt before returning to Today. An uncertain outcome remains
visible and directs the user to check Tasks.

## Release continuity

Settings displays the running release and the cached worker generation.
Its update check reports the browser's connectivity, progress state,
failed installation, up-to-date status or the waiting replacement.
It provides summary release notes. The existing worker still verifies all
required asset digests and waits for old clients to close. Pause or finish
Focus and let saves finish before closing. A recovered running session
requires the same explicit duration review. The application does not
force a refresh, clear storage or migrate a workspace on update.

A future separately approved replacement should serve the intact verified
artifact at the existing founder origin and `/personal/` scope. Keep the
previous verified artifact and a protected export before switching what
the origin serves. A Git commit alone changes no installed app. The
preview stays isolated while this checkpoint is under review.
