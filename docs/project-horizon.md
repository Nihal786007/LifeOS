# Project Horizon

LifeOS Personal adds two connected widget types beside the existing offline
widgets. Open **Edit dashboard → Widget Library** and add **Weather** or
**RSS News**. Save the layout, then use **Enable connection** on the widget.
**Refresh now** retrieves public information. Source options and refresh
preferences are in the dashboard editor. Disconnect stops refresh and retains
the last successful data until you clear it, change the source, or remove the
widget.

| Widget | Source and data | Use and attribution |
|---|---|---|
| Weather | Open-Meteo Forecast API. Current model conditions and three days of daily minimums, maximums and condition codes for manually chosen coordinates. | The free endpoint is for non-commercial use. Data are CC BY 4.0. The widget credits Open-Meteo and flags rounded temperatures. The published free limits are 600/minute, 5,000/hour, 10,000/day and 300,000/month. [Forecast documentation](https://open-meteo.com/en/docs) · [Terms](https://open-meteo.com/en/terms) · [Attribution](https://open-meteo.com/en/license) |
| RSS News | NASA News Releases and NASA Recently Published. Up to eight titles, dates when supplied, short summaries and original links. | NASA publishes feeds for RSS readers. Horizon credits NASA, limits excerpts and leaves the full article and media on NASA's site. A numeric allowance was not established. [NASA RSS directory](https://www.nasa.gov/rss-feeds/) · [NASA media guidelines](https://www.nasa.gov/nasa-brand-center/images-and-media/) |

The personal use path has no API subscription cost. Forecast API access and
the data licence are separate. Review subscription requirements and any
app-level rate limits before public or commercial distribution. The weather
provider receives the two coordinates you choose and ordinary request metadata.
LifeOS transmits no account, workspace, Task, Habit, Planning or ATLAS data.

## Isolation and refresh

The existing Personal document still uses `connect-src 'none'`. On refresh only,
the application mounts a frame with `sandbox="allow-scripts"` and no
same-origin permission. Its entire script is pinned by a CSP hash. It accepts
one request from its actual parent at the expected origin and returns to a
single-use message port. Both the network URLs and weather query fields are
constructed from reviewed identifiers and checked inputs. It rejects redirects,
omits credentials and referrers, enforces stream limits, and treats RSS as
untrusted XML. Normalized information is validated before it enters the cache.
The shell includes the frame file for a compatible offline update. Response
data use workspace IndexedDB entries outside the PWA shell cache.

Manual refresh is the default. Hourly and daily refresh run while the widget
is visible on the dashboard. The minimum interval for each widget is one
minute. Requests for the same source in one workspace tab share the in-flight
fetch. An IndexedDB reservation fences the same widget across tabs. Timeouts,
abort, response limits, backoff and bounded Retry-After reduce repeated traffic.
Cached content carries a last-success timestamp. Offline, stale and failure
labels preserve the distinction between saved data and a success.

Cache rows belong to the workspace and a specific widget/source pair. A
layout change, disconnect, clear or remove retires the old attempt.
Connections and their preferences travel in protected backups. On restore,
the candidate requires a fresh enable action, and transient provider data
stay out of the archive. Earlier format-1 backups remain supported.

## Capture and event tracking

Universal Capture recognizes the two reviewed feed URLs. A link or pasted
date starts a preview and can be prepared as a supported widget or saved to
the existing inbox. Countdown and Bookmark support a user-recorded review
date. Changing a relevant field removes that review date until you confirm
again. Countdown uses the date you save and keeps working offline.
A public link does not fetch its page automatically. Structured event
providers and arbitrary RSS endpoints are outside this checkpoint.

## Local verification and preview

Build with `npx --no-install vite build --config vite.personal.config.ts` and
verify with `node scripts/verify-personal-pwa.mjs`. Start a separate preview
with `npx --no-install vite preview --config vite.personal.config.ts --host 127.0.0.1 --port 5299 --strictPort`.

The disposable browser pilot accepts `--horizon` for controlled fixtures
or `--horizon-live` for the reviewed NASA and Open-Meteo endpoints.
An optional `--port=5301` isolates a test server from other pilots. Live
and fixture proofs are reported separately.
