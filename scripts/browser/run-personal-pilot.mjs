import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, realpath, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { release, tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { containsBundleExposure } from "../ci/security-check.mjs";

const executable = process.argv[2];
if (!executable) throw Error("Pass the absolute path of an installed Chromium browser");
const tempRoot = await realpath(tmpdir());
const profile = await mkdtemp(join(tempRoot, "lifeos-personal-pilot-"));
const downloads = join(profile, "downloads");
await mkdir(downloads);
const assets = new Map([["/", await readFile("dist-personal/index.html")]]);
for (const name of await readdir("dist-personal/assets")) {
  assert.match(name, /^[-a-zA-Z0-9_]+\.(?:js|css)$/);
  const bytes = await readFile("dist-personal/assets/" + name);
  assert.equal(containsBundleExposure(bytes.toString()), false);
  assets.set("/assets/" + name, bytes);
}
const server = createServer((req, res) => {
  if (!assets.has(req.url)) { res.writeHead(404).end(); return; }
  res.setHeader("Content-Type", req.url.endsWith(".js") ? "application/javascript" :
    req.url.endsWith(".css") ? "text/css" : "text/html");
  res.end(assets.get(req.url));
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const origin = "http://127.0.0.1:" + server.address().port;
const chrome = spawn(executable, ["--headless", "--remote-debugging-port=0", "--user-data-dir=" + profile,
  "--no-first-run", "--no-default-browser-check", "--disable-background-networking", "--disable-component-update",
  "--disable-sync", "--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", "about:blank"],
{ windowsHide: true, stdio: "ignore" });
let spawnError;
chrome.once("error", error => { spawnError = error; });
async function poll(fn) {
  let failure;
  for (let i = 0; i < 100; i++) {
    if (spawnError) throw spawnError;
    try { return await fn(); } catch (error) { failure = error; }
    await delay(100);
  }
  throw failure;
}

async function connect(url, onEvent = () => undefined) {
  const ws = new WebSocket(url);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });
  let id = 0;
  const pending = new Map();
  ws.onmessage = event => {
    const message = JSON.parse(event.data);
    const request = pending.get(message.id);
    if (!request) {
      onEvent(message);
      return;
    }
    pending.delete(message.id);
    clearTimeout(request.timer);
    if (message.error) request.reject(Error(message.error.message));
    else request.resolve(message.result);
  };
  return {
    send(method, params = {}) {
      const current = ++id;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(current);
          reject(Error(method + " timed out"));
        }, 12_000);
        pending.set(current, { resolve, reject, timer });
        ws.send(JSON.stringify({ id: current, method, params }));
      });
    },
    close() {
      for (const request of pending.values()) {
        clearTimeout(request.timer);
        request.reject(Error("Browser transport closed"));
      }
      pending.clear();
      ws.close();
    },
  };
}


let browser, page;
try {
  const port = await poll(async () => Number((await readFile(join(profile, "DevToolsActivePort"), "utf8")).split(/\r?\n/)[0]));
  const endpoint = "http://127.0.0.1:" + port;
  const get = async path => (await fetch(endpoint + path)).json();
  const version = await get("/json/version");
  browser = await connect(version.webSocketDebuggerUrl);
  await browser.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloads });
  const { targetId } = await browser.send("Target.createTarget", { url: "about:blank" });
  const target = await poll(async () => {
    const row = (await get("/json/list")).find(candidate => candidate.id === targetId);
    assert.ok(row);
    return row;
  });
  const outside = [];
  const exceptions = [];
  const contentPolicyViolations = [];
  page = await connect(target.webSocketDebuggerUrl, message => {
    if (message.method === "Network.requestWillBeSent") {
      const url = message.params.request.url;
      if (!url.startsWith(origin + "/") && !url.startsWith("blob:" + origin + "/") &&
          url !== "about:blank" && !url.startsWith("data:")) outside.push(new URL(url).protocol + new URL(url).origin);
    }
    if (message.method === "Runtime.exceptionThrown") exceptions.push(message.params.exceptionDetails.text);
    if (message.method === "Log.entryAdded" && message.params.entry.source === "security" && message.params.entry.level === "error") {
      contentPolicyViolations.push("browser security error");
    }
  });
  await page.send("Network.enable");
  await page.send("Runtime.enable");
  await page.send("Log.enable");
  await page.send("Page.enable");
  await page.send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
    const observer = new MutationObserver(() => {
      const status = [...document.querySelectorAll("[role=status]")];
      if (status.some(element => element.textContent.includes("Opening your local workspace"))) {
        window.personalPilotSawLoading = true;
        observer.disconnect();
      }
    });
    observer.observe(document, { childList: true, subtree: true });
  })()` });
  await page.send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  async function evaluate(expression) {
    const response = await page.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (response.exceptionDetails) throw Error(response.exceptionDetails.exception?.description ?? response.exceptionDetails.text);
    return response.result.value;
  }
  async function see(text) {
    await poll(async () => {
      if ((await evaluate("document.body.innerText")).includes(text)) return;
      const alert = await evaluate('document.querySelector("[role=alert]")?.innerText');
      assert.fail(text + (alert ? " (page alert: " + alert + ")" : ""));
    });
  }
  const match = label => '[...document.querySelectorAll("button")].find(el => el.getClientRects().length && !el.disabled && (el.innerText.trim() === ' +
    JSON.stringify(label) + ' || el.getAttribute("aria-label") === ' + JSON.stringify(label) + '))';
  async function click(label) {
    const query = match(label);
    await poll(async () => assert.ok(await evaluate("Boolean(" + query + ")"), label + " button missing"));
    await evaluate(query + ".click()");
  }
  async function fill(selector, value) {
    await poll(async () => assert.equal(await evaluate(`document.querySelector(${JSON.stringify(selector)})?.disabled`), false, selector));
    await evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set;
      setter.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
  }
  async function key(name, modifiers = 0) {
    const code = name === "Tab" ? 9 : 27;
    for (const type of ["rawKeyDown", "keyUp"]) {
      await page.send("Input.dispatchKeyEvent", { type, key: name, code: name, windowsVirtualKeyCode: code, modifiers });
    }
  }
  const readRows = `async (name, store, key) => {
    const database = await new Promise((resolve, reject) => {
      const request = indexedDB.open(name);
      request.onupgradeneeded = () => request.transaction.abort();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise((resolve, reject) => {
        const rows = database.transaction(store, "readonly").objectStore(store);
        const request = key === undefined ? rows.getAll() : rows.get(key);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    } finally { database.close(); }
  }`;
  const selector = () => evaluate(`(${readRows})("lifeos-personal-selection-v1", "selection", "current")`);
  const inventory = id => evaluate(`(${readRows})(${JSON.stringify("lifeos-universal-local-" + id)}, "records")`);
  async function selectBackup(path) {
    const { root } = await page.send("DOM.getDocument");
    const { nodeId } = await page.send("DOM.querySelector", { nodeId: root.nodeId, selector: 'input[type="file"]' });
    assert.ok(nodeId);
    await page.send("DOM.setFileInputFiles", { nodeId, files: [path] });
  }
  async function verifyXP(xp) {
    await click("Analytics");
    await see("Lifetime XP");
    const displayed = await evaluate('[...document.querySelectorAll("p")].find(el => el.innerText.trim() === "Lifetime XP")?.nextElementSibling?.innerText.trim()');
    assert.equal(displayed, "+" + xp);
  }
  await page.send("Page.navigate", { url: origin });
  await see("Welcome to LifeOS");
  await click("Start fresh");
  await see("Capture inbox");
  assert.equal(await evaluate("window.personalPilotSawLoading"), true);
  await click("Planning");
  await click("New Goal");
  await see("New Life Goal");
  await key("Escape");
  assert.equal(await evaluate('Boolean(document.querySelector("dialog[open]"))'), false);
  await click("New Goal");
  await fill('input[placeholder="Get into MIT"]', "Synthetic research portfolio");
  const targetDate = await evaluate('(() => { const now = new Date(); return new Date(now.getFullYear(), now.getMonth() + 2, 0, 12).toISOString().slice(0, 10); })()');
  await fill('dialog input[type="date"]', targetDate);
  await click("Create Goal");
  await see("Synthetic research portfolio");
  if (await evaluate("Boolean(" + match("Open goal workspace") + ")")) await click("Open goal workspace");
  const planLabel = await poll(async () => {
    const labels = await evaluate('[...document.querySelectorAll("button")].map(el => el.innerText.trim()).filter(Boolean)');
    const label = labels.find(text => /^Plan .+ \d{4}$/.test(text));
    assert.ok(label, "Plan a linked month. Visible options: " + labels.join(", "));
    return label;
  });
  await click(planLabel);
  await fill('input[placeholder^="Example:"]', "Synthetic monthly draft");
  await click("Plan Month");
  await see("Synthetic monthly draft");
  console.log("PASS Goal dialog Escape, goal creation and linked monthly outcome");
  const monthToggle = '[...document.querySelectorAll("button")].find(button => button.innerText.includes("Synthetic monthly draft"))';
  await poll(async () => assert.ok(await evaluate("Boolean(" + monthToggle + ")"), "Monthly outcome expansion"));
  await evaluate(monthToggle + ".click()");
  await click("Plan Week");
  await fill('input[placeholder="What should this week accomplish?"]', "Synthetic weekly outline");
  await click("Create Weekly Focus");
  await see("Synthetic weekly outline");
  await click("Add Task");
  await fill('input[placeholder="What needs to be done?"]', "Synthetic outline task");
  await click("Add Task");
  await see("Synthetic outline task");
  console.log("PASS linked weekly focus and task");
  await click("Habits");
  await fill('input[placeholder="e.g. Read 30 minutes"]', "Synthetic reading");
  await click("Select Every Day");
  await click("Add Habit");
  await see("Synthetic reading");
  await click("ATLAS brief");
  await see("ATLAS morning brief");
  await see("Synthetic outline task");
  await see("Synthetic reading");
  await click("Refresh brief");
  console.log("PASS synthetic habit and deterministic ATLAS brief");
  await page.send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  assert.equal(await evaluate("navigator.onLine"), false);
  await click("Focus");
  const focusId = await poll(async () => {
    const id = await evaluate('[...document.querySelectorAll("#focus-task option")].find(el => el.innerText === "Synthetic outline task")?.value');
    assert.ok(id, "Canonical task is available in Focus");
    return id;
  });
  await fill("#focus-task", focusId);
  await click("Start Focus");
  await delay(1100);
  await click("End Session");
  await fill("#local-focus-duration", "1");
  await click("Save confirmed duration");
  await see("Focus session saved.");
  await click("Complete Task");
  await see("Capture inbox");
  await page.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  console.log("PASS loaded offline Focus and canonical task completion");
  const startup = performance.now();
  await page.send("Page.reload", { ignoreCache: true });
  await see("Capture inbox");
  const reloadMs = Math.round(performance.now() - startup);
  const original = await selector();
  const backedUp = await inventory(original.active);
  const history = backedUp.filter(row => row.collection === "execution-history").map(row => row.value.record);
  assert.equal(history.filter(row => row.type === "task_completed" && row.entityId === Number(focusId)).length, 1);
  const focusEvents = history.filter(row => row.type === "system" && row.metadata?.eventKind === "focus_session_completed" && row.entityId === Number(focusId));
  assert.equal(focusEvents.length, 1);
  assert.equal(focusEvents[0].xpAwarded, 0);
  const xp = history.reduce((total, row) => total + row.xpAwarded, 0);
  assert.ok(xp > 0, "Task completion awarded History-derived XP");
  await verifyXP(xp);
  await click("Settings");
  await fill('label:has(input) input:not([type])', "Synthetic backed-up profile");
  await click("Save profile");
  await see("Profile saved on this device.");
  const archiveSource = await inventory(original.active);
  const password = "Synthetic pilot archive only";
  await fill('input[autocomplete="new-password"]', password);
  await click("Download protected backup");
  await see("Backup download started.");
  const backupPath = join(downloads, "lifeos-workspace.lifeos");
  const protectedText = await poll(() => readFile(backupPath, "utf8"));
  const envelope = JSON.parse(protectedText);
  assert.equal(envelope.type, "lifeos-protected-workspace");
  assert.ok(envelope.ciphertext);
  assert.ok(!protectedText.includes("Synthetic") && !protectedText.includes(focusId) && !protectedText.includes(password));
  await fill('label:has(input) input:not([type])', "Synthetic original only");
  await click("Save profile");
  const originalAfterBackup = await poll(async () => {
    const rows = await inventory(original.active);
    assert.ok(rows.some(row => row.collection === "profiles" && row.value.record.name === "Synthetic original only"));
    assert.notDeepEqual(rows, archiveSource);
    return rows;
  });
  await selectBackup(backupPath);
  await fill('input[autocomplete="off"][type="password"]', "Incorrect synthetic password");
  await click("Inspect backup");
  await see("Could not verify this protected backup");
  assert.deepEqual(await selector(), original);
  await fill('input[autocomplete="off"][type="password"]', password);
  await click("Inspect backup");
  await see("Restored workspace verified");
  assert.deepEqual(await selector(), original);
  await click("Open restored workspace");
  const restored = await poll(async () => {
    const selection = await selector();
    assert.notEqual(selection.active, original.active);
    assert.equal(selection.previous, original.active);
    return selection;
  });
  await page.send("Page.reload", { ignoreCache: true });
  await see("Capture inbox");
  assert.deepEqual(await selector(), restored);
  await verifyXP(xp);
  const restoredRows = await inventory(restored.active);
  for (const domain of ["life-goals", "monthly-outcomes", "weekly-focuses", "tasks", "habit-definitions", "execution-history", "profiles"]) {
    const records = rows => rows.filter(row => row.collection === domain).sort((a, b) => a.value.order - b.value.order).map(row => {
      if (domain !== "profiles") return row.value.record;
      const preferences = { ...row.value.record };
      delete preferences.xp;
      delete preferences.level;
      return preferences;
    });
    assert.ok(records(archiveSource).length > 0, domain);
    assert.deepEqual(records(restoredRows), records(archiveSource), domain);
  }
  await click("Settings");
  await click("Return to previous workspace");
  await click("Confirm return");
  await poll(async () => assert.equal((await selector()).active, original.active));
  await page.send("Page.reload", { ignoreCache: true });
  await see("Capture inbox");
  assert.equal((await selector()).active, original.active);
  assert.deepEqual(await inventory(original.active), originalAfterBackup);
  console.log("PASS derived XP, protected download, incorrect password rejection, verified candidate, activation, reload and exact original preservation");
  for (const width of [390, 768, 1366]) {
    await page.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: false });
    if (width < 1024 && await evaluate("Boolean(" + match("Open navigation menu") + ")")) await click("Open navigation menu");
    await click("Settings");
    await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] });
    for (const [theme, expected] of [["Light", "light"], ["Dark", "dark"], ["System", "dark"], ["Light", "light"]]) {
      await click(theme);
      await poll(async () => {
        assert.equal(await evaluate("document.documentElement.dataset.theme"), expected);
        assert.equal(await evaluate(match(theme) + '.getAttribute("aria-pressed")'), "true");
      });
      assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth"), width + "px settings overflow");
    }
    if (width < 1024 && await evaluate("Boolean(" + match("Open navigation menu") + ")")) await click("Open navigation menu");
    await click("Planning");
    await see("Synthetic research portfolio");
    assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth"), width + "px planning overflow");
    await evaluate(match("New Goal") + ".focus()");
    await click("New Goal");
    await see("New Life Goal");
    const inside = 'document.activeElement.closest("dialog[open]") !== null';
    await evaluate(match("New Goal") + ".focus()");
    assert.equal(await evaluate(inside), true, width + "px background control must remain unfocusable");
    for (const modifier of [0, 8]) for (let n = 0; n < 14; n++) {
      await key("Tab", modifier);
      assert.equal(await evaluate(inside), true, width + "px dialog focus containment");
    }
    assert.ok(await evaluate('document.querySelector("dialog[open]").getBoundingClientRect().width < innerWidth'));
    await key("Escape");
    await poll(async () => assert.equal(await evaluate('Boolean(document.querySelector("dialog[open]"))'), false));
    assert.ok(await evaluate("document.activeElement === " + match("New Goal")), "Focus restored");
    console.log("PASS " + width + "px navigation, themes, no horizontal overflow, keyboard containment and focus return");
  }
  const { identifier } = await page.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `(() => {
      const open = IDBFactory.prototype.open;
      IDBFactory.prototype.open = function (name, ...rest) {
        if (name === "lifeos-personal-selection-v1") throw new DOMException("Synthetic storage fault", "SecurityError");
        return Reflect.apply(open, this, [name, ...rest]);
      };
    })()`,
  });
  await page.send("Page.reload", { ignoreCache: true });
  await see("Retry opening workspace");
  assert.equal(await evaluate('document.querySelector("[role=alert]") !== null'), true);
  await page.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
  await page.send("Page.reload", { ignoreCache: true });
  await see("Capture inbox");
  assert.deepEqual(await inventory(original.active), originalAfterBackup);
  console.log("PASS simulated selector-open failure and recovery without data changes");
  assert.deepEqual(outside, []);
  assert.deepEqual(exceptions, []);
  assert.deepEqual(contentPolicyViolations, []);
  console.log(JSON.stringify({ browser: version.Browser, os: release(), reloadMs, xp, externalRequests: outside.length, exceptions: exceptions.length }));
  console.log("PASS account-free start, canonical page navigation, persistence on reload, and zero external requests");
} finally {
  page?.close();
  if (browser) {
    await Promise.race([browser.send("Browser.close").catch(() => undefined), delay(1000)]);
    browser.close();
  }
  chrome.kill();
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
  const resolvedProfile = await realpath(profile);
  assert.equal(resolvedProfile, profile);
  assert.equal(dirname(resolvedProfile), tempRoot);
  assert.match(basename(resolvedProfile), /^lifeos-personal-pilot-[a-z0-9]+$/i);
  await rm(resolvedProfile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
