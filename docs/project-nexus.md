# Project Nexus

LifeOS Personal opens the existing Today overview until you save a widget
arrangement. Select **Edit dashboard** to open the editor, then use the
**Widget Library** or arrange the starting set. **Earlier** and **Later**
work with touch or keyboard. **Compact** and **Wide** control desktop
placement. On narrow screens the grid uses one column. Select **Save layout**
to apply the draft or **Cancel changes** to keep the last saved arrangement.
**Today overview** remains available beside the customized dashboard.

The library includes Tasks, Habits, Goals, Focus, ATLAS, Progress, Quick
Capture, Countdown, Sticky Note, Bookmark, Photo, Clock and World Clock.
The productivity widgets use the full modules' canonical workspace providers,
read models and trusted execution contracts. You can hide or remove a widget
without deleting the underlying Tasks, Habits or other canonical information.
Removing a personal widget removes the content stored in that widget.

## Import and display

Paste or drop text and website links, or choose a local JPEG, PNG or WebP.
Review the preview before saving it as a Capture or preparing a widget.
An unambiguous ISO date or a date written with an English month name can
preselect a date for a Countdown. Enter the event title and confirm the date
and time zone before saving. Countdown dates are manual. A bookmarked URL
does not fetch a page or verify an event date.

A date-only Countdown shows **Today** throughout its target day in the
selected zone. An optional time uses that zone's rules. A repeated time
uses its first occurrence. A skipped time elapses at the next valid wall time.
A linked site opens only on request. Notes and imported text are plain text.
Photos are decoded and re-encoded locally, with 512 KiB per processed image
and a 2 MiB aggregate image budget per layout. The layout allows 16 widgets.

## Persistence and recovery

An owner-bound, revisioned layout record lives in the active workspace's
existing local database. The record holds order, size, visibility, version,
configuration and bounded portable image data. A save checks the revision
inside the write transaction. A concurrent edit cannot overwrite a newer
revision. Review the saved arrangement before retrying a conflict.

The current release reads format-1 archives from before Nexus and preserves
their Today overview. New protected archives include an optional dashboard
dataset containing the complete arrangement and widget images. Restore
validates it in a separate candidate, assigns the new workspace owner and
retains widget IDs. A release predating Nexus may reject an archive that
contains that dataset. Keep a current Nexus build for recovery. Wallpaper and
device-level appearance retain their separate storage and download behavior.

Unsupported or damaged layouts are left in storage. The app opens the Today
overview and reports that the arrangement could not be read. No database
upgrade or automatic destructive conversion is required. Future widget
versions need an explicit migration before writing those layouts.

## Implementation boundaries

The allowlisted registry defines stable types, versioned configurations,
renderers, supported sizes, canonical dependencies, destinations and actions.
The editor and widget rendering code load on demand and remain available
through the existing offline shell. Future online providers can add a
separately reviewed source and read cache with explicit permissions, refresh
policy and freshness evidence. This release uses only device data and time.

The browser pilot uses disposable data and port 5296.

```powershell
npx --no-install vite build --config vite.personal.config.ts
node scripts/verify-personal-pwa.mjs
node scripts/browser/run-personal-pilot.mjs 'C:\Program Files\Google\Chrome\Application\chrome.exe' 'C:\Temp\NexusScreenshots' --nexus
```
