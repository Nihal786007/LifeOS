import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { JSDOM } from "jsdom";
import { executionFixture } from "./localExecutionFixtures.ts";
import { localB } from "./localIndexedDBFixtures.ts";
import { allowedArticleUrl, feedFromUrl, feeds, normalizeWeather, retryDelay, validWeather } from "../../src/personal/connectors/contracts.ts";
import { connectorCache, MIN_REQUEST_INTERVAL } from "../../src/personal/connectors/cache.ts";
import { dashboardRepository } from "../../src/personal/widgets/dashboardRepository.ts";
import { newWidget, withConnection, type ConnectedWidget } from "../../src/personal/widgets/widgetLayout.ts";
import { exportWorkspaceArchive, parseWorkspaceArchive } from "../../src/data/recovery/workspaceArchive.ts";
import { restoreWorkspaceCandidate } from "../../src/data/recovery/restoreWorkspaceCandidate.ts";

const start = 1_790_000_000_000;
const config = { city: "Fixture", latitude: "52.52", longitude: "13.41", enabled: true, interval: "manual" as const };
const weather = (): Extract<ConnectedWidget, { type: "weather" }> => ({ ...newWidget("weather"), type: "weather", config });
const forecast = {
  current_units: { temperature_2m: "°C" }, daily_units: { temperature_2m_min: "°C", temperature_2m_max: "°C" },
  current: { temperature_2m: 12, weather_code: 3 },
  daily: { time: ["2026-11-25", "2026-11-26", "2026-11-27"], temperature_2m_min: [5, 6, 7],
    temperature_2m_max: [12, 13, 14], weather_code: [3, 0, 1] },
};
const success = { status: "ok" as const, information: normalizeWeather(forecast)! };

test("weather validates units, ranges, series and actual calendar dates", () => {
  assert.ok(success.information.type === "weather");
  assert.equal(success.information.current.temperature, 12);
  assert.equal(normalizeWeather({ ...forecast, current_units: { temperature_2m: "°F" } }), undefined);
  assert.equal(normalizeWeather({ ...forecast, current: { temperature_2m: 1000, weather_code: 44 } }), undefined);
  assert.equal(normalizeWeather({ ...forecast, daily: { ...forecast.daily, time: ["2026-02-30", "2026-03-01", "2026-03-02"] } }), undefined);
});

test("source validation accepts only reviewed feeds, article origins and bounded coordinates", () => {
  assert.equal(feedFromUrl(feeds["nasa-news"].url), "nasa-news");
  for (const url of ["javascript:alert(1)", "https://www.nasa.gov.evil.invalid/feed/", "https://www.nasa.gov/feed/?x=1"]) {
    assert.equal(feedFromUrl(url), undefined);
  }
  for (const url of ["http://www.nasa.gov/a", "https://user@www.nasa.gov/a", "https://127.0.0.1/a"]) assert.equal(allowedArticleUrl(url), false);
  assert.ok(validWeather(config));
  assert.ok(!validWeather({ ...config, latitude: "52.0001" }));
});

test("one reservation wins across tabs and enforces a refresh floor", async t => {
  const f = executionFixture(t), a = f.make(), b = f.make(), scope = f.authority(), widget = weather();
  await dashboardRepository(a.database, scope).save(0, [widget]);
  const one = connectorCache(a.database, scope, widget), two = connectorCache(b.database, scope, widget);
  assert.equal(await one.reserve(start, false), null);
  const attempts = await Promise.all([one.reserve(start, true), two.reserve(start, true)]);
  assert.equal(attempts.filter(Boolean).length, 1);
  assert.equal(await one.finish(attempts.find(Boolean)!, success, start + 10), true);
  assert.equal(await two.reserve(start + MIN_REQUEST_INTERVAL - 1, true), null);
  await assert.rejects(connectorCache(a.database, f.authority(localB), widget).read());
});

test("rate-limit backoff honors Retry-After and retains the last success", async t => {
  const f = executionFixture(t), ws = f.make(), scope = f.authority(), widget = weather();
  await dashboardRepository(ws.database, scope).save(0, [widget]);
  const cache = connectorCache(ws.database, scope, widget);
  await cache.finish((await cache.reserve(start, true))!, success, start + 10);
  const later = start + MIN_REQUEST_INTERVAL;
  await cache.finish((await cache.reserve(later, true))!, { status: "limited", retryAfterMs: 900_000 }, later + 10);
  const row = await cache.read();
  assert.deepEqual(row.information, success.information);
  assert.equal(row.retrievedAt, start + 10);
  assert.equal(row.nextAllowed, later + 900_010);
  assert.equal(await cache.reserve(row.nextAllowed - 1, true), null);
  assert.equal(retryDelay(1, 0, true), 300_000);
  assert.equal(retryDelay(6, 100_000_000, false), 86_400_000);
});

test("disconnect, reconnect, hiding and cache removal fence late results", async t => {
  const f = executionFixture(t), ws = f.make(), scope = f.authority(), widget = weather();
  const repo = dashboardRepository(ws.database, scope);
  await repo.save(0, [widget]);
  const cache = connectorCache(ws.database, scope, widget);
  const id = (await cache.reserve(start, true))!;
  await repo.save(1, [withConnection(widget, false)]);
  assert.equal(await cache.reserve(start + MIN_REQUEST_INTERVAL, true), null);
  await repo.save(2, [widget]);
  assert.equal(await cache.finish(id, success, start + 10), false);
  const id2 = (await cache.reserve(start + MIN_REQUEST_INTERVAL, true))!;
  await cache.clear();
  assert.equal(await cache.finish(id2, success, start + MIN_REQUEST_INTERVAL + 1), false);
  await repo.save(3, [{ ...widget, hidden: true }]);
  assert.equal(await cache.reserve(start + 2 * MIN_REQUEST_INTERVAL, true), null);
});

test("location changes and removal discard source cache without touching Tasks", async t => {
  const f = executionFixture(t), ws = f.make(), scope = f.authority(), widget = weather();
  await f.seed(ws);
  const repo = dashboardRepository(ws.database, scope);
  await repo.save(0, [widget]);
  const cache = connectorCache(ws.database, scope, widget);
  await cache.finish((await cache.reserve(start, true))!, success, start + 1);
  const moved = { ...widget, config: { ...config, latitude: "19.08", enabled: false } };
  await repo.save(1, [moved]);
  assert.equal((await connectorCache(ws.database, scope, moved).read()).information, null);
  await repo.save(2, []);
  assert.equal((await ws.services.taskRepository.initialize()).length, 2);
});

test("candidate recovery carries source settings and review dates, with permissions off and no cache", async t => {
  const f = executionFixture(t), ws = f.make(), scope = f.authority(), widget = weather();
  const countdown = { ...newWidget("countdown"), type: "countdown" as const, config: {
    title: "Fixture", date: "2026-12-18", time: "", zone: "UTC", url: "https://example.invalid/event", reviewedAt: "2026-11-25",
  } };
  await dashboardRepository(ws.database, scope).save(0, [widget, countdown]);
  const cache = connectorCache(ws.database, scope, widget);
  await cache.finish((await cache.reserve(start, true))!, success, start + 1);
  const raw = await exportWorkspaceArchive(ws.database, scope);
  assert.ok(!Object.hasOwn((await parseWorkspaceArchive(raw)).data, "connector-cache"));
  const restored = await restoreWorkspaceCandidate(raw, scope, { factory: f.f.factory, channelFactory: null });
  const candidate = f.make(restored.identity), other = f.authority(restored.identity);
  assert.deepEqual((await dashboardRepository(candidate.database, other).read()).widgets, [withConnection(widget, false), countdown]);
  assert.equal((await connectorCache(candidate.database, other, widget).read()).information, null);
  assert.equal((await cache.read()).information?.type, "weather");
});

test("the connector frame only accepts its parent and rejects unreviewed input, redirects and unsafe XML", async () => {
  const script = readFileSync(new URL("../../personal-app/pwa/connector-frame.js", import.meta.url), "utf8");
  const window = new JSDOM().window;
  const parent = {}, origin = "http://127.0.0.1:5296";
  async function reply(request: object, content: string | null, redirect = false) {
    const actions: string[] = [];
    let listen!: (event: object) => void;
    const vm = createContext({ window, parent, location: { href: origin + "/personal/connector-frame.html" }, URL,
      URLSearchParams, TextDecoder, AbortSignal, DOMParser: window.DOMParser,
      addEventListener: (_: string, handler: typeof listen) => { listen = handler; },
      removeEventListener() {},
      fetch: async (url: string, init: RequestInit) => {
        actions.push(url);
        assert.equal(init.credentials, "omit"); assert.equal(init.referrerPolicy, "no-referrer");
        assert.equal(init.redirect, "error");
        if (redirect) throw Error("Browser refused a redirect");
        return new Response(content, { headers: { "content-type": "application/rss+xml" } });
      },
    });
    runInContext(script, vm);
    const message = runInContext("(" + JSON.stringify({ version: 1, request }) + ")", vm);
    listen({ source: {}, origin, data: message, ports: [{}] });
    assert.deepEqual(actions, []);
    const result = await new Promise<{ status: string }>(resolve => listen({
      source: parent, origin, data: message, ports: [{ postMessage: resolve, close() {} }],
    }));
    return { status: result.status, actions };
  }
  const news = { type: "news", feed: "nasa-news" };
  try {
    assert.deepEqual(await reply({ ...news, extra: "not accepted" }, ""), { status: "invalid", actions: [] });
    assert.deepEqual(await reply({ ...news, feed: "https://127.0.0.1/" }, ""), { status: "invalid", actions: [] });
    assert.deepEqual(await reply(news, null, true), { status: "unavailable", actions: [feeds["nasa-news"].url] });
    assert.equal((await reply(news, "<!DOCTYPE rss><rss/>")).status, "invalid");
    assert.equal((await reply(news, "X".repeat(512_001))).status, "invalid");
  } finally { window.close(); }
});
