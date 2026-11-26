import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { unlockWorkspaceArchive } from "../../src/data/recovery/protectedWorkspaceArchive.ts";

export function prepareHorizonFixtures(assets, base) {
  const hash = (value, encoding = "hex") => createHash("sha256").update(value).digest(encoding);
  const path = base + "connector-frame.html";
  const html = assets.get(path).toString();
  const script = html.match(/<script>([\s\S]*)<\/script>$/)[1];
  const fixture = `
    window.fetch = async (input, options) => {
      const url = new URL(input);
      if (options.credentials !== "omit" || options.redirect !== "error" || options.referrerPolicy !== "no-referrer")
        throw Error("Invalid fixture request");
      if (url.href === "https://www.nasa.gov/feed/") {
        await new Promise(resolve => setTimeout(resolve, 2500));
        return new Response("X".repeat(512001), { headers: { "content-type": "application/rss+xml" } });
      }
      if (url.href === "https://www.nasa.gov/news-release/feed/") return new Response(
        '<rss><channel><item><title>Horizon fixture article</title><link>https://www.nasa.gov/news/</link>' +
        '<description><![CDATA[<img src="https://example.invalid/unsafe" onerror="window.bad=1"> Short summary.]]></description>' +
        '</item><item><title>Rejected</title><link>javascript:alert(1)</link></item></channel></rss>',
        { headers: { "content-type": "application/rss+xml" } });
      if (url.origin !== "https://api.open-meteo.com" || url.pathname !== "/v1/forecast") throw Error("Unexpected fixture destination");
      if (url.searchParams.get("latitude") === "1") return new Response(null, { status: 429, headers: { "retry-after": "420" } });
      if (url.searchParams.get("latitude") === "2") return new Response("{", { headers: { "content-type": "application/json" } });
      const data = { current: { temperature_2m: 21, weather_code: 0 }, current_units: { temperature_2m: "°C" },
        daily_units: { temperature_2m_min: "°C", temperature_2m_max: "°C" },
        daily: { time: ["2026-11-25", "2026-11-26", "2026-11-27"], temperature_2m_min: [14, 13, 12],
          temperature_2m_max: [21, 22, 23], weather_code: [0, 2, 3] } };
      await new Promise(resolve => setTimeout(resolve, url.searchParams.get("latitude") === "3" ? 6000 : 450));
      return new Response(JSON.stringify(data), { headers: { "content-type": "application/json" } });
    };
  `;
  const frame = html.replace("sha256-" + hash(script, "base64"), "sha256-" + hash(fixture + script, "base64"))
    .replace("<script>", () => "<script>" + fixture);
  const old = JSON.parse(assets.get(base + "personal-release.json"));
  const worker = assets.get(base + "service-worker.js").toString().split("\n").slice(1).join("\n");
  const { id: previousId, ...metadata } = old;
  assert.match(previousId, /^[a-f0-9]{64}$/);
  const unsigned = { ...metadata, files: { ...old.files, "connector-frame.html": hash(frame) } };
  const release = { ...unsigned, id: hash(JSON.stringify(unsigned) + worker) };
  assets.set(path, Buffer.from(frame));
  assets.set(base + "personal-release.json", Buffer.from(JSON.stringify(release)));
  assets.set(base + "service-worker.js", Buffer.from("const RELEASE = " + JSON.stringify(release) + ";\n" + worker));
}

export async function runHorizonPilot({ live, click, see, evaluate, poll, fill, selector, inventory, viewport, screenshot,
  reload, changeNetwork, verifyWallpaper, applyUpdate, backupDir, selectBackup, selectDownloadDirectory, waitForBackupDownload, openArticle,
  recoveryCycles = 1, retainedHorizonFixture }) {
  const source = (await selector()).active;
  const records = (id = source) => inventory(id);
  const wait = expression => poll(async () => assert.ok(await evaluate(expression), expression));
  const until = (kind, text) => wait(`document.querySelector('[data-widget="${kind}"]')?.innerText.includes(${JSON.stringify(text)})`);
  const select = (label, value) => evaluate(`(() => {
    const input = [...document.querySelectorAll("label")].find(label => label.textContent.startsWith(${JSON.stringify(label)}))?.querySelector("select");
    if (!input) throw Error("Missing source selector");
    input.value = ${JSON.stringify(value)}; input.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);
  const clickIn = (kind, label) => poll(async () => assert.equal(await evaluate(`(() => {
    const button = [...document.querySelectorAll('[data-widget="${kind}"] button')].find(button => !button.disabled && button.textContent.trim() === ${JSON.stringify(label)});
    if (!button) return false; button.click(); return true;
  })()`), true, kind + " " + label));
  const watchFrames = () => evaluate(`(() => {
    window.horizonFrames = 0;
    new MutationObserver(records => { for (const record of records) for (const node of record.addedNodes)
      if (node.nodeName === "IFRAME" && node.src.endsWith("/connector-frame.html")) window.horizonFrames++;
    }).observe(document.body, { childList: true, subtree: true });
  })()`);
  const cacheRows = async (id = source) => (await records(id)).filter(row => row.collection === "connector-cache");
  if (!live) {
    await click("Cancel session");
    await see("Session cancelled.");
    await click("Leave Focus Mode");
  }
  await viewport(1366);
  await watchFrames();
  const canonical = (await records()).filter(row => !["dashboard-layout", "connector-cache"].includes(row.collection));
  await click("Edit dashboard");
  await click("Widget Library");
  await click("Add Weather");
  await select("Weather city", "Berlin");
  await click("Widget Library");
  await fill('section[aria-label="Import to dashboard"] textarea', "https://www.nasa.gov/news-release/feed/");
  await click("Preview import");
  await see("Suggested widget: RSS News");
  await click("Review widget");
  await fill('input[aria-label="Personal category"]', "Space");
  await click("Widget Library");
  await fill('section[aria-label="Import to dashboard"] textarea', "Synthetic film premiere 2040-12-18");
  await click("Preview import");
  await click("Review widget");
  await fill('input[aria-label="Event title"]', "Synthetic film premiere");
  await click("Mark date reviewed");
  await click("Save layout");
  await until("weather", "Disconnected");
  await until("news", "Disconnected");
  assert.equal(await evaluate("window.horizonFrames"), 0);
  assert.equal((await cacheRows()).length, 0);
  await clickIn("weather", "Enable connection");
  const weatherStarted = performance.now();
  await clickIn("weather", "Refresh now");
  if (!live) await until("weather", "Refreshing");
  await until("weather", "Last successful update");
  const weatherMs = Math.round(performance.now() - weatherStarted);
  if (!live) await until("weather", "21°C");
  await clickIn("news", "Enable connection");
  const rssStarted = performance.now();
  await clickIn("news", "Refresh now");
  await until("news", "Last successful update");
  const rssMs = Math.round(performance.now() - rssStarted);
  const reported = await cacheRows();
  assert.equal(reported.length, 2);
  assert.ok(reported.every(row => row.value.retrievedAt > 0));
  assert.equal(await evaluate("window.horizonFrames"), 2);
  assert.ok(await evaluate(`[...document.querySelectorAll('[data-widget="news"] ul a')].every(a =>
    a.href.startsWith("https://") && a.target === "_blank" && a.rel.includes("noreferrer"))`));
  assert.equal(await evaluate(`Boolean(document.querySelector('[data-widget="news"] img, [data-widget="news"] script'))`), false);
  assert.deepEqual((await records()).filter(row => !["dashboard-layout", "connector-cache"].includes(row.collection)), canonical);
  await evaluate(`document.querySelector('[data-widget="weather"]').scrollIntoView({block:"start"})`);
  await screenshot(live ? "horizon-live" : "horizon-fixtures");
  await viewport(390);
  assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth"));
  await screenshot(live ? "horizon-live-mobile" : "horizon-fixtures-mobile");
  await viewport(1366);
  await changeNetwork(true);
  await reload();
  await until("weather", "Offline");
  await until("news", "Cached");
  await until("countdown", "days left");
  await until("countdown", "Date reviewed by you");
  assert.deepEqual(await cacheRows(), reported);
  if (!live) {
    await evaluate(`document.querySelector('[data-widget="weather"]').scrollIntoView({block:"start"})`);
    await screenshot("horizon-offline");
  }
  await changeNetwork(false);
  await until("weather", "Connected");
  if (live) {
    await openArticle();
    console.log(JSON.stringify({ horizon: "live", widgetRequests: 2, originalArticleOpened: true, weatherMs, rssMs,
      cachedRecordBytes: Buffer.byteLength(JSON.stringify(reported)) }));
    return;
  }

  const beforeUpdate = await records();
  await applyUpdate();
  await until("weather", "Last successful update");
  assert.deepEqual(await records(), beforeUpdate);
  await evaluate(`(() => {
    window.horizonClock = Date.now;
    Date.now = () => window.horizonClock() + 86400001;
    document.dispatchEvent(new Event("visibilitychange"));
  })()`);
  await until("weather", "Stale");
  await evaluate('Date.now = window.horizonClock; delete window.horizonClock; document.dispatchEvent(new Event("visibilitychange"))');
  await verifyWallpaper();
  const password = "Synthetic Horizon archive only";
  const restorePassword = 'input[autocomplete="off"][type="password"]';
  const candidates = new Set();
  let rejected = 0;
  for (let cycle = 1; cycle <= recoveryCycles; cycle++) {
    const downloadDirectory = join(backupDir, "recovery-" + cycle);
    await mkdir(downloadDirectory);
    await selectDownloadDirectory(downloadDirectory);
    await click("Settings");
    await fill('input[autocomplete="new-password"]', password);
    const file = await waitForBackupDownload(downloadDirectory, async () => {
      await click("Download protected backup");
      await see("Backup download started.");
    });
    const downloaded = await readFile(file);
    const archive = JSON.parse(await unlockWorkspaceArchive(downloaded.toString("utf8"), password));
    assert.equal(archive.inventory["dashboard-layout"], 1);
    assert.equal(archive.inventory["connector-cache"], undefined);
    if (retainedHorizonFixture && cycle === 1) {
      await writeFile(join(retainedHorizonFixture, "synthetic-horizon.lifeos"), downloaded, { flag: "wx" });
    }
    console.log("PASS Horizon cycle " + cycle + " downloaded envelope decrypts and validates independently");
    if (cycle === 1 && recoveryCycles > 1) {
      const envelope = JSON.parse(downloaded.toString("utf8"));
      const altered = { ...envelope, ciphertext: (envelope.ciphertext[0] === "A" ? "B" : "A") + envelope.ciphertext.slice(1) };
      const invalid = [
        [file, "Incorrect synthetic Horizon password"],
        [join(backupDir, "truncated.json"), password, downloaded.subarray(0, -10)],
        [join(backupDir, "altered.json"), password, JSON.stringify(altered)],
        [join(backupDir, "version.json"), password, JSON.stringify({ ...envelope, version: 99 })],
      ];
      const selection = await selector();
      for (const [path, secret, data] of invalid) {
        if (data !== undefined) await writeFile(path, data);
        await selectBackup(path);
        await fill(restorePassword, secret);
        await click("Inspect backup");
        await see("Could not verify this protected backup");
        await poll(async () => assert.equal(await evaluate('document.querySelector(\'input[autocomplete="off"][type="password"]\')?.disabled'), false));
        assert.deepEqual(await selector(), selection);
        assert.deepEqual(await records(), beforeUpdate);
        rejected++;
      }
      const inject = async (target, method, replacement, message) => {
        await selectBackup(file);
        await fill(restorePassword, password);
        await evaluate(`(() => {
          const prototype = ${target}.prototype;
          const method = ${JSON.stringify(method)};
          const saved = prototype[method];
          prototype[method] = ${replacement};
          window.restoreRecoveryPilotMethod = () => { prototype[method] = saved; };
        })()`);
        try {
          await click("Inspect backup");
          await see(message);
          assert.deepEqual(await selector(), selection);
          assert.deepEqual(await records(), beforeUpdate);
          rejected++;
        } finally {
          await evaluate("window.restoreRecoveryPilotMethod(); delete window.restoreRecoveryPilotMethod");
        }
      };
      await inject("Blob", "text", "function() { return Promise.reject(new DOMException('Synthetic file read denied', 'NotReadableError')); }",
        "The selected backup file could not be read.");
      await inject("IDBFactory", "open", `function(name, ...args) {
        if (typeof name === "string" && name.startsWith("lifeos-universal-local-") && name !== ${JSON.stringify("lifeos-universal-local-" + source)}) {
          throw new DOMException("Synthetic candidate storage quota", "QuotaExceededError");
        }
        return saved.call(this, name, ...args);
      }`, "The backup passed verification, but the restored workspace could not be prepared.");
    }
    await selectBackup(file);
    await fill(restorePassword, password);
    const readyFile = await evaluate(`(async () => {
      const input = document.querySelector('input[type="file"][accept*=".lifeos"]');
      const file = input?.files?.[0];
      const bytes = file && await file.arrayBuffer();
      const digest = bytes && Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
        byte => byte.toString(16).padStart(2, "0")).join("");
      return { size: file?.size, valid: input?.form?.checkValidity(), digest };
    })()`);
    assert.equal(readyFile.size, downloaded.length);
    assert.equal(readyFile.digest, createHash("sha256").update(downloaded).digest("hex"));
    assert.ok(readyFile.valid);
    console.log("PASS Horizon browser can read the exact downloaded backup bytes before inspection");
    await click("Inspect backup");
    await see("Restored workspace verified");
    await click("Open restored workspace");
    await until("weather", "Disconnected");
    await until("news", "Disconnected");
    const restored = (await selector()).active;
    assert.notEqual(restored, source);
    assert.ok(!candidates.has(restored));
    candidates.add(restored);
    assert.equal((await cacheRows(restored)).length, 0);
    await until("countdown", "Date reviewed by you");
    await click("Settings");
    await click("Return to previous workspace");
    await click("Confirm return");
    await until("weather", "Last successful update");
    assert.deepEqual(await records(), beforeUpdate);
  }
  console.log(JSON.stringify({ horizonRecovery: { restored: candidates.size, rejected, originalPreserved: true } }));

  await watchFrames();
  await click("Edit dashboard");
  await click("Configure RSS News");
  await select("RSS source", "nasa-recent");
  await click("Save layout");
  await until("news", "Disconnected");
  await clickIn("news", "Enable connection");
  await clickIn("news", "Refresh now");
  await until("news", "unsupported information");
  await clickIn("weather", "Clear cached information");
  await wait('!document.querySelector(\'[data-widget="weather"]\').innerText.includes("Last successful update")');
  async function moveWeather(latitude, label) {
    await click("Edit dashboard");
    await click("Configure Weather");
    await fill('input[aria-label="Location label"]', label);
    await fill('input[aria-label="Latitude"]', latitude);
    await click("Save layout");
    await until("weather", "Disconnected");
    await clickIn("weather", "Enable connection");
    await clickIn("weather", "Refresh now");
  }
  await moveWeather("1", "Rate limit fixture");
  await until("weather", "rate limited");
  assert.ok(await evaluate(`[...document.querySelectorAll('[data-widget="weather"] button')].find(b => b.textContent.includes("Refresh now")).disabled`));
  await moveWeather("2", "Invalid fixture");
  await until("weather", "unsupported information");
  await moveWeather("3", "Cancellation fixture");
  await wait('document.querySelector("iframe[sandbox]")?.getAttribute("sandbox") === "allow-scripts"');
  await clickIn("weather", "Disconnect");
  await until("weather", "Disconnected");
  await wait('!document.querySelector("iframe[sandbox]")');
  await poll(async () => assert.ok((await cacheRows()).every(row => row.value.ticket === null)));
  await click("Edit dashboard");
  await click("Remove Weather");
  await click("Remove RSS News");
  await click("Save layout");
  await until("countdown", "days left");
  await poll(async () => assert.equal((await cacheRows()).length, 0));
  assert.deepEqual((await records()).filter(row => !["dashboard-layout", "connector-cache"].includes(row.collection)), canonical);
  console.log(JSON.stringify({ horizon: "controlled", cachedRecordBytes: Buffer.byteLength(JSON.stringify(reported)), requestsObservedAfterRestore: await evaluate("window.horizonFrames") }));
}
