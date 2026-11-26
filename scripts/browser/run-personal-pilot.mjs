import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { release, tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { containsBundleExposure } from "../ci/security-check.mjs";
import { runNexusPilot } from "./nexus-pilot.mjs";
import { deferNextBackupRead, prepareHorizonFixtures, runHorizonPilot, runRecoveryCycles } from "./horizon-pilot.mjs";
import { runPrimePilot } from "./prime-pilot.mjs";
import { runEvolutionPilot } from "./evolution-pilot.mjs";
import { proveFirstOpening, proveRepeatOpening, proveSignatureControls, proveSignatureInteractions, signatureRecorder } from "./signature-pilot.mjs";
import { proveEchoEmpty, proveEchoPopulated, proveNativeEcho, proveScheduledEcho, syntheticSpeech } from "./echo-pilot.mjs";

const executable = process.argv[2];
const screenshots = process.argv.slice(3).find(arg => !arg.startsWith("--"));
const signature = process.argv.includes("--signature");
const motionMatrix = process.argv.includes("--motion-matrix");
const echo = process.argv.includes("--echo");
const echoAuto = process.argv.includes("--echo-auto");
const echoNative = process.argv.includes("--echo-native");
const echoNativeWindow = process.argv.includes("--echo-native-window");
if (echoNativeWindow && !echoNative) throw Error("Windowed speech verification requires the native ECHO check");
if ((echo && echoAuto) || ((echo || echoAuto) && echoNative)) throw Error("Choose one speech verification mode");
if ((signature || motionMatrix) && !screenshots) throw Error("Pass an evidence directory for Signature motion recordings");
const recorder = signature || motionMatrix ? signatureRecorder(screenshots) : null;
const openingOff = process.argv.includes("--opening-off");
const horizonLive = process.argv.includes("--horizon-live");
const horizonFixtures = process.argv.includes("--horizon");
const horizon = horizonLive || horizonFixtures;
const recoveryCycles = Number(process.argv.find(arg => /^--recovery-cycles=[1-9][0-9]?$/.test(arg))?.split("=")[1] ?? 1);
const recoveryOnly = process.argv.includes("--recovery-only");
const recoveryFixture = process.argv.find(arg => arg.startsWith("--recovery-fixture="))?.slice(19);
if (recoveryOnly && (!recoveryFixture || horizonFixtures || horizonLive)) throw Error("Recovery stress requires an explicit synthetic archive and no live provider fixtures");
const retainedHorizonFixture = process.argv.includes("--retain-synthetic-recovery-fixture") ? screenshots : undefined;
if (process.argv.includes("--retain-synthetic-recovery-fixture") && (!horizonFixtures || !retainedHorizonFixture)) {
  throw Error("Retaining a synthetic backup requires the controlled Horizon run and an evidence directory");
}
const evolution = process.argv.includes("--evolution");
const prime = evolution || echoAuto || process.argv.includes("--prime");
const offset = ((6 - new Date().getUTCHours() + 36) % 24) - 12;
const primeZone = !offset ? "UTC" : "Etc/GMT" + (offset > 0 ? "-" : "+") + Math.abs(offset);
const startupSamples = Number(process.argv.find(arg => /^--startup=[1-9]\d?$/.test(arg))?.split("=")[1] ?? 0);
const build = process.argv.find(arg => arg.startsWith("--build="))?.slice(8) ?? "dist-personal";
const updateBuild = process.argv.find(arg => arg.startsWith("--update-to="))?.slice(12);
const rehearseMigration = process.argv.includes("--migration");
if (horizonLive && horizonFixtures) throw Error("Choose live or fixture verification");
if (startupSamples && horizon) throw Error("Startup measurements use the unmodified offline shell");
const portArgument = process.argv.find(arg => /^--port=\d{4,5}$/.test(arg));
const serverPort = portArgument ? Number(portArgument.split("=")[1]) : 5296;
if (!executable) throw Error("Pass the absolute path of an installed Chromium browser");
const tempRoot = await realpath(tmpdir());
const profile = await mkdtemp(join(tempRoot, "lifeos-personal-pilot-"));
const downloads = join(profile, "downloads");
await mkdir(downloads);
const base = "/personal/";
async function readFrozenBuild(directory) {
  const manifest = await readFile(join(directory, "personal-release.json"));
  const release = JSON.parse(manifest);
  assert.equal(release.scope, base);
  const worker = await readFile(join(directory, "service-worker.js"));
  assert.equal(worker.toString().split("\n")[0], "const RELEASE = " + JSON.stringify(release) + ";");
  const files = new Map([[base + "personal-release.json", manifest], [base + "service-worker.js", worker]]);
  for (const [name, digest] of Object.entries(release.files)) {
    assert.match(name, /^(?:assets\/[-a-zA-Z0-9_]+\.(?:js|css)|(?:index|connector-frame)\.html|manifest\.webmanifest|icon-(?:192|512|maskable)\.png)$/);
    const bytes = await readFile(join(directory, name));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), digest);
    if (!name.endsWith(".png")) assert.equal(containsBundleExposure(bytes.toString()), false);
    files.set(base + name, bytes);
  }
  files.set(base, files.get(base + "index.html"));
  return { release, files };
}
const { release: releaseManifest, files: assets } = await readFrozenBuild(build);
const html = assets.get(base);
const exactUpdate = updateBuild ? await readFrozenBuild(updateBuild) : undefined;
if (exactUpdate) {
  assert.ok(!horizon && releaseManifest.channel);
  assert.equal(exactUpdate.release.channel, releaseManifest.channel);
  assert.equal(exactUpdate.release.schema, releaseManifest.schema);
  assert.notEqual(exactUpdate.release.id, releaseManifest.id);
}
if (horizonFixtures) prepareHorizonFixtures(assets, base);
const serveArtifacts = (req, res) => {
  if (!assets.has(req.url)) { res.writeHead(404).end(); return; }
  res.setHeader("Content-Type", req.url.endsWith(".js") ? "application/javascript" :
    req.url.endsWith(".css") ? "text/css" : req.url.endsWith(".png") ? "image/png" :
      req.url.endsWith(".webmanifest") ? "application/manifest+json" : req.url.endsWith(".json") ? "application/json" : "text/html");
  res.end(assets.get(req.url));
};
const server = createServer(serveArtifacts);
function startServer() {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(serverPort, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
}
async function stopServer() {
  if (server.listening) {
    const closed = new Promise(resolve => server.close(resolve));
    server.closeAllConnections();
    await closed;
  }
}
const origin = "http://127.0.0.1:" + serverPort;
const manifestId = origin + base;
const chromeArgs = [...(echoNativeWindow ? [] : ["--headless"]), "--remote-debugging-port=0", "--user-data-dir=" + profile,
  "--no-first-run", "--no-default-browser-check", "--disable-background-networking", "--disable-component-update",
  "--disable-sync", "--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1" +
  (horizonLive ? ", EXCLUDE api.open-meteo.com, EXCLUDE www.nasa.gov, EXCLUDE science.nasa.gov" : ""), "about:blank"];
let spawnError;
let chrome, browser, page, targetId, endpoint, version, nativeInstalled;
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


const get = async path => (await fetch(endpoint + path, { signal: AbortSignal.timeout(1000) })).json();
const downloadEvents = new Map();
async function selectDownloadDirectory(downloadPath) {
  await browser.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath, eventsEnabled: true });
}
async function waitForBackupDownload(directory, trigger) {
  downloadEvents.clear();
  await trigger();
  const { filePath } = await poll(async () => {
    const matches = [...downloadEvents.values()].filter(event => event.name === "lifeos-workspace.lifeos");
    assert.equal(matches.length, 1, "Expected exactly one protected backup download");
    assert.equal(matches[0].state, "completed", "Chromium must report a completed protected backup");
    return matches[0];
  });
  const path = join(directory, "lifeos-workspace.lifeos");
  if (filePath) assert.equal(await realpath(filePath), await realpath(path), "The completed download is the exact selected path");
  return path;
}
async function startChrome() {
  spawnError = undefined;
  const portFile = join(profile, "DevToolsActivePort");
  await rm(portFile, { force: true });
  chrome = spawn(executable, chromeArgs, { windowsHide: true, stdio: "ignore" });
  chrome.once("error", error => { spawnError = error; });
  version = await poll(async () => {
    const [port, socketPath] = (await readFile(portFile, "utf8")).split(/\r?\n/);
    assert.ok(Number(port) > 0 && socketPath?.startsWith("/devtools/browser/"));
    endpoint = "http://127.0.0.1:" + port;
    const runningVersion = await get("/json/version");
    assert.equal(new URL(runningVersion.webSocketDebuggerUrl).pathname, socketPath);
    return runningVersion;
  });
  browser = await connect(version.webSocketDebuggerUrl, message => {
    const event = message.params;
    if (message.method === "Browser.downloadWillBegin") downloadEvents.set(event.guid, { name: event.suggestedFilename });
    if (message.method === "Browser.downloadProgress" && downloadEvents.has(event.guid)) {
      Object.assign(downloadEvents.get(event.guid), { state: event.state, filePath: event.filePath });
    }
  });
  await selectDownloadDirectory(downloads);
}
async function stopChrome() {
  page?.close();
  page = undefined;
  const exited = chrome?.exitCode === null && chrome.signalCode === null && chrome.pid ? once(chrome, "exit") : undefined;
  if (browser) {
    await Promise.race([browser.send("Browser.close").catch(() => undefined), delay(1000)]);
    browser.close();
    browser = undefined;
  }
  if (exited) {
    const clean = await Promise.race([exited.then(() => true), delay(20000).then(() => false)]);
    if (!clean) {
      chrome.kill();
      await exited;
      throw Error("Chromium did not close normally.");
    }
  }
}
const outside = [];
const exceptions = [];
const contentPolicyViolations = [];
const cacheResponses = new Set();
let newWindowRequest;
async function attach(id, expectedOrigin = origin) {
  page?.close();
  targetId = id;
  const target = await poll(async () => {
    const row = (await get("/json/list")).find(candidate => candidate.id === targetId);
    assert.ok(row);
    return row;
  });
  page = await connect(target.webSocketDebuggerUrl, message => {
    recorder?.onEvent(page, message);
    if (message.method === "Page.windowOpen") newWindowRequest = message.params;
    if (message.method === "Network.requestWillBeSent") {
      const url = message.params.request.url;
      if (!url.startsWith(expectedOrigin + "/") && !url.startsWith("blob:" + expectedOrigin + "/") &&
          url !== "about:blank" && !url.startsWith("data:")) outside.push(new URL(url).protocol + new URL(url).origin);
    }
    if (message.method === "Runtime.exceptionThrown") exceptions.push(message.params.exceptionDetails.text);
    if (message.method === "Network.responseReceived" && message.params.response.fromServiceWorker) {
      cacheResponses.add(new URL(message.params.response.url).pathname);
    }
    if (message.method === "Log.entryAdded" && message.params.entry.source === "security" && message.params.entry.level === "error") {
      contentPolicyViolations.push("browser security error");
    }
  });
  await page.send("Network.enable");
  await page.send("Runtime.enable");
  await page.send("Log.enable");
  await page.send("Page.enable");
  if (prime) await page.send("Emulation.setTimezoneOverride", { timezoneId: primeZone });
  await page.send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
}
async function installedAppCommand(command, params) {
  const method = "PWA." + command;
  try {
    return await page.send(method, params);
  } catch (error) {
    if (!error.message.includes("wasn't found")) throw error;
    return browser.send(method, params);
  }
}
try {
  await startServer();
  await startChrome();
  await attach((await browser.send("Target.createTarget", { url: "about:blank" })).targetId);
  if (echo || echoAuto) await page.send("Page.addScriptToEvaluateOnNewDocument", { source: syntheticSpeech });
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
    await poll(async () => assert.equal(await evaluate(`(() => {
      const el = ${query};
      if (!el) return false;
      el.click();
      return true;
    })()`), true, label + " button missing"));
  }
  async function viewport(width, height = 900) {
    await page.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  }
  async function screenshot(name) {
    if (!screenshots) return;
    await mkdir(screenshots, { recursive: true });
    await evaluate(`(() => {
      const sidebar = document.querySelector("aside[aria-label='Primary navigation']");
      const profile = sidebar?.querySelector("div.border-t h3");
      if (profile && !sidebar.hasAttribute("data-aurora-sidebar")) profile.textContent = "Synthetic preview";
    })()`);
    await delay(340);
    await evaluate("document.fonts.ready.then(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))))");
    const capture = await page.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    await writeFile(join(screenshots, name + ".png"), Buffer.from(capture.data, "base64"));
  }
  async function captureOverview() {
    if (!screenshots) return;
    const image = await evaluate('document.querySelector(".aurora-wallpaper img")?.src');
    for (const [route, evidence] of [["Dashboard", "Capture inbox"], ["Planning", "Synthetic research portfolio"],
      ["Tasks", "Tasks"], ["Habits", "Synthetic reading"], ["ATLAS brief", "ATLAS morning brief"],
      ["Analytics", "Analytics"], ["Reviews", "Reviews"],
      ["Settings", "Personal settings"], ["Focus", "Start Focus"]]) {
      await click(route);
      await poll(async () => assert.ok(await evaluate(`document.querySelector("main")?.innerText.includes(${JSON.stringify(evidence)})`), route));
      await verifyWallpaperLayer();
      assert.equal(await evaluate('document.querySelector(".aurora-wallpaper img").src'), image);
      assert.equal(await evaluate('document.querySelector(".aurora-root").dataset.glass'), "on");
      await screenshot(route.toLowerCase().replaceAll(" ", "-"));
      if (route === "Settings") {
        await evaluate('document.getElementById("personal-appearance").scrollIntoView({ block: "start" })');
        await screenshot("appearance-studio");
      }
    }
    await click("Leave Focus Mode");
    await viewport(768);
    await screenshot("tablet-today");
    await viewport(390, 844);
    await click("Open navigation menu");
    await screenshot("mobile-navigation");
    await click("ATLAS brief");
    await viewport(1366);
  }
  async function fill(selector, value) {
    await poll(async () => assert.equal(await evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el || el.disabled) return false;
      const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set;
      setter.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    })()`), true, selector));
  }
  async function key(name, modifiers = 0) {
    const code = { Tab: 9, Enter: 13, Escape: 27 }[name];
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
  async function selectFile(path, selector) {
    const { root } = await page.send("DOM.getDocument");
    const { nodeId } = await page.send("DOM.querySelector", { nodeId: root.nodeId, selector });
    assert.ok(nodeId);
    await page.send("DOM.setFileInputFiles", { nodeId, files: [path] });
  }
  const selectBackup = path => selectFile(path, 'input[type="file"][accept*=".lifeos"]');
  const seeRunningFocus = () => poll(async () => assert.ok(await evaluate(
    '[...document.querySelectorAll("main p")].some(el => el.getClientRects().length && el.textContent === "Focused now")'), "running Focus session"));
  const savedAppearance = () => evaluate(`(${readRows})("lifeos-personal-appearance-v1", "preferences", "current").then(async result => {
    if (!result) return;
    const { dark, light, accent, opacity, sidebarOpacity } = result.settings;
    const digest = dark.photo && await crypto.subtle.digest("SHA-256", await dark.photo.arrayBuffer());
    return { revision: result.revision, scene: dark.scene, light: light.scene, accent, opacity, sidebarOpacity,
      scale: dark.scale, x: dark.x, blur: dark.blur, brightness: dark.brightness,
      photoBytes: dark.photo?.size, photoDigest: digest && Array.from(new Uint8Array(digest)) };
  })`);
  const verifyWallpaperLayer = () => poll(async () => assert.ok(await evaluate(`(() => {
    const layer = document.querySelector(".aurora-wallpaper");
    return layer?.getAttribute("aria-hidden") === "true" && getComputedStyle(layer).position === "fixed" &&
      getComputedStyle(layer).pointerEvents === "none" && layer.nextElementSibling?.contains(document.querySelector("main")) &&
      layer.querySelector("img")?.naturalWidth === 1400;
  })()`), "decoded wallpaper behind the current page"));
  let portableAppearance;
  async function appearancePilot() {
    if (!await evaluate('Boolean(document.querySelector(".aurora-root"))')) return;
    async function center(label) {
      const selector = match(label);
      return await poll(async () => {
        const point = await evaluate(`(() => {
          const item = ${selector};
          const box = item?.getBoundingClientRect();
          return box && { x: Math.round(box.left + box.width / 2), y: Math.round(box.top + box.height / 2) };
        })()`);
        assert.ok(point, label);
        return point;
      });
    }
    const trigger = await center("Command palette");
    // Focusing the underlying control dismisses or suppresses a delayed
    // automatic film before this pointer interaction is measured.
    await evaluate(match("Command palette") + ".focus()");
    await poll(async () => assert.equal(await evaluate('Boolean(document.querySelector("[data-signature-film]"))'), false));
    await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...trigger });
    await poll(async () => assert.ok(await evaluate('document.querySelector(".aurora-command-trigger").matches(":hover")')));
    await page.send("Input.dispatchMouseEvent", { type: "mousePressed", ...trigger, button: "left", buttons: 1, clickCount: 1 });
    assert.ok(await evaluate('document.querySelector(".aurora-command-trigger").matches(":active")'));
    await page.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...trigger, button: "left", clickCount: 1 });
    await see("Command palette");
    await key("Escape");
    await poll(async () => assert.equal(await evaluate('document.activeElement?.getAttribute("aria-label")'), "Command palette"));
    await viewport(390, 844);
    await page.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
    const menu = await center("Open navigation menu");
    await page.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [menu] });
    await page.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await poll(async () => assert.equal(await evaluate('document.activeElement?.hasAttribute("data-drawer-close")'), true));
    await evaluate(match("Open Quick Capture") + ".focus()");
    assert.ok(await evaluate('document.activeElement?.hasAttribute("data-drawer-close")'));
    await key("Tab", 8);
    assert.ok(await evaluate('Boolean(document.activeElement?.closest("[data-aurora-sidebar]"))'));
    await key("Escape");
    await poll(async () => assert.equal(await evaluate('document.activeElement?.getAttribute("aria-label")'), "Open navigation menu"));
    await page.send("Emulation.setTouchEmulationEnabled", { enabled: false });
    await viewport(1366);
    await click("Collapse sidebar");
    await poll(async () => assert.ok(await evaluate('document.querySelector("[data-collapsed]")?.getBoundingClientRect().width <= 81')));
    await click("Expand sidebar");
    await poll(async () => assert.ok(await evaluate(`(() => {
      const sidebar = document.querySelector("[data-aurora-sidebar]");
      return sidebar && !sidebar.hasAttribute("data-collapsed") &&
        !sidebar.getAnimations().some(animation => animation.transitionProperty === "width");
    })()`), "Expanded sidebar settles before capturing wallpaper layout"));
    await page.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "k", code: "KeyK", windowsVirtualKeyCode: 75, modifiers: 2 });
    await page.send("Input.dispatchKeyEvent", { type: "keyUp", key: "k", code: "KeyK", windowsVirtualKeyCode: 75, modifiers: 2 });
    await see("Command palette");
    await fill('dialog input[aria-controls="personal-commands"]', "wallpaper");
    await click("Open Appearance Studio");
    await see("Appearance Studio");
    assert.equal(await evaluate('document.activeElement.id'), "personal-appearance");
    await click("Dark");
    await click("Dusk");
    await screenshot("dark-dusk");
    await click("Light");
    await click("Paper");
    await screenshot("light-paper");
    await click("Dark");
    await click("Violet");
    const interfaceState = () => evaluate(`(() => {
      const root = document.querySelector(".aurora-root");
      const colors = getComputedStyle(root);
      return { theme: document.documentElement.dataset.theme, colors: ["accent", "app", "text", "surface", "focus"]
        .map(token => colors.getPropertyValue("--lifeos-" + token)), density: root.dataset.density,
        motion: root.dataset.motion, main: document.querySelector("main").clientWidth,
        sidebar: document.querySelector("[data-aurora-sidebar]").clientWidth };
    })()`);
    const unchangedInterface = await interfaceState();
    for (const variant of ["bright", "dark", "busy", "minimal"]) {
      const pixels = await evaluate(`(() => {
        const canvas = document.createElement("canvas"); canvas.width = 1400; canvas.height = 900;
        const ctx = canvas.getContext("2d");
        const variant = ${JSON.stringify(variant)};
        ctx.fillStyle = { bright: "#fdf5c8", dark: "#070b21", busy: "#402857", minimal: "#b3c6cd" }[variant];
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        if (variant === "busy") {
          for (let y = 0; y < 900; y += 24) for (let x = 0; x < 1400; x += 24) {
            ctx.fillStyle = "hsl(" + ((x * 41 + y * 19) % 360) + " 90% " + ((x + y) % 48 === 0 ? 85 : 12) + "%)";
            ctx.fillRect(x, y, 24, 24);
          }
        } else if (variant === "minimal") {
          ctx.fillStyle = "#839f9b"; ctx.fillRect(0, 540, 1400, 360);
        }
        return canvas.toDataURL("image/png").split(",")[1];
      })()`);
      const image = join(profile, "wallpaper-" + variant + ".png");
      await writeFile(image, Buffer.from(pixels, "base64"));
      await selectFile(image, 'input[type="file"][accept^="image/"]');
      await verifyWallpaperLayer();
      assert.deepEqual(await interfaceState(), unchangedInterface);
      await screenshot("wallpaper-" + variant);
      await click("Discard preview");
      assert.equal(await evaluate('Boolean(document.querySelector(".aurora-wallpaper img"))'), false);
      await click("Violet");
    }
    await click("Light");
    await click("Paper");
    await click("Dark");
    const sample = await evaluate(`(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 1400; canvas.height = 900;
      const p = canvas.getContext("2d");
      const sky = p.createLinearGradient(0, 0, 850, 900);
      sky.addColorStop(0, "#fff"); sky.addColorStop(.44, "#c78a72"); sky.addColorStop(1, "#1e2947");
      p.fillStyle = sky; p.fillRect(0, 0, 1400, 900);
      p.fillStyle = "#070f27"; p.beginPath(); p.moveTo(0, 780); p.lineTo(570, 420);
      p.lineTo(720, 720); p.lineTo(1110, 370); p.lineTo(1400, 730); p.lineTo(1400, 900); p.lineTo(0, 900); p.fill();
      return canvas.toDataURL("image/png").split(",")[1];
    })()`);
    const photoPath = join(profile, "synthetic-landscape.png");
    await writeFile(photoPath, Buffer.from(sample, "base64"));
    await selectFile(photoPath, 'input[type="file"][accept^="image/"]');
    await verifyWallpaperLayer();
    assert.deepEqual(await interfaceState(), unchangedInterface);
    await evaluate('document.querySelector(".aurora-studio details").open = true');
    await click("Wallpaper glass");
    assert.ok(await evaluate('Number(getComputedStyle(document.querySelector(".aurora-scrim")).opacity) < .5'));
    await screenshot("custom-glass");
    await click("High readability");
    await screenshot("high-readability");
    await click("Wallpaper glass");
    await fill('input[aria-label="Dim wallpaper"]', "14");
    await fill('input[aria-label="Wallpaper zoom"]', "125");
    await fill('input[aria-label="Horizontal position"]', "31");
    await fill('input[aria-label="Blur"]', "2");
    await fill('input[aria-label="Brightness"]', "85");
    const sidebar = 'document.querySelector("[data-aurora-sidebar]")';
    const opaque = await evaluate(`getComputedStyle(${sidebar}).backgroundColor`);
    await fill('input[aria-label="Sidebar opacity"]', "69");
    await fill('input[aria-label="Card opacity"]', "72");
    await poll(async () => assert.notEqual(await evaluate(`getComputedStyle(${sidebar}).backgroundColor`), opaque));
    assert.equal(await evaluate('document.querySelector(".aurora-wallpaper img").style.transform'), "scale(1.25)");
    assert.deepEqual(await interfaceState(), unchangedInterface);
    await click("Save appearance");
    await see("Appearance saved on this browser.");
    const saved = await savedAppearance();
    assert.equal(saved.scene, "photo");
    assert.equal(saved.light, "paper");
    assert.equal(saved.accent, "violet");
    assert.deepEqual([saved.scale, saved.x, saved.blur, saved.brightness, saved.opacity, saved.sidebarOpacity], [125, 31, 2, 85, 72, 69]);
    assert.ok(saved.photoBytes > 0 && saved.photoBytes <= 3 * 1024 * 1024);
    if (releaseManifest.channel) {
      const accent = () => evaluate('getComputedStyle(document.querySelector(".aurora-root")).getPropertyValue("--lifeos-accent").trim()');
      const originalAccent = await accent();
      const hex = 'input[aria-invalid][maxlength="7"]';
      await fill(hex, "#ff1400");
      await poll(async () => assert.notEqual(await accent(), originalAccent));
      await click("Light");
      await screenshot("ascend-custom-accent-light");
      await click("Dark");
      await screenshot("ascend-custom-accent-dark");
      await fill(hex, "#xyzxyz");
      await poll(async () => assert.equal(await evaluate('[...document.querySelectorAll(".aurora-studio button")].find(button => button.textContent.trim() === "Save appearance")?.disabled'), true));
      await fill(hex, "#ff1400");
      await evaluate('document.querySelector(".aurora-studio details").open = true');
      await fill('input[aria-label="Button glass intensity"]', "100");
      await fill('input[aria-label="Surface tint intensity"]', "80");
      await poll(async () => assert.equal(await evaluate('document.querySelector(".aurora-root").style.getPropertyValue("--aurora-glass-light")'), "100%"));
      await selectDownloadDirectory(downloads);
      await click("Export appearance profile");
      const profilePath = await poll(async () => {
        const names = (await readdir(downloads)).filter(name => name.endsWith(".json"));
        assert.equal(names.length, 1);
        const path = join(downloads, names[0]);
        const document = JSON.parse(await readFile(path, "utf8"));
        assert.equal(document.format, "lifeos-appearance");
        return path;
      });
      portableAppearance = profilePath;
      await click("Discard preview");
      assert.equal(await accent(), originalAccent);
      await selectFile(profilePath, 'input[type="file"][accept^=".json"]');
      await see("Profile loaded into preview.");
      await verifyWallpaperLayer();
      assert.notEqual(await accent(), originalAccent);
      assert.deepEqual(await savedAppearance(), saved);
      await screenshot("ascend-profile-preview");
      await click("Discard preview");
      assert.equal(await accent(), originalAccent);
      console.log("PASS custom contrast-protected accent, validation, glass controls and portable wallpaper preview without saving");
    }
    await click("Check for update");
    await see(releaseManifest.channel ? "No compatible update is waiting." : "This installation is up to date.");
    for (const button of ["Remove wallpaper", "Reset wallpaper"]) {
      await click(button);
      await poll(async () => assert.equal(await evaluate('Boolean(document.querySelector(".aurora-wallpaper img"))'), false));
      assert.deepEqual(await interfaceState(), unchangedInterface);
      assert.deepEqual(await savedAppearance(), saved);
      await click("Discard preview");
      await verifyWallpaperLayer();
    }
    await page.send("Page.reload");
    await see("Capture inbox");
    assert.deepEqual(await savedAppearance(), saved);
    await verifyWallpaperLayer();
    console.log("PASS keyboard command palette, collapsible navigation, uploaded wallpaper, independent themes and appearance reload");
    return saved;
  }
  async function verifyXP(xp) {
    await click("Analytics");
    await see("Lifetime XP");
    const displayed = await evaluate('[...document.querySelectorAll("p")].find(el => el.innerText.trim() === "Lifetime XP")?.nextElementSibling?.innerText.trim()');
    assert.equal(displayed, "+" + xp);
  }
  if (signature) await recorder.start(page, "signature-cinematic");
  if (releaseManifest.audio === false) {
    await page.send("Page.addScriptToEvaluateOnNewDocument", { source: syntheticSpeech });
  }
  await page.send("Page.navigate", { url: origin + base });
  await see("Welcome to LifeOS");
  if (signature) {
    await proveFirstOpening({ evaluate, poll, screenshot });
    await recorder.finish(page);
  }
  await click("Start fresh");
  await see("Capture inbox");
  assert.equal(await evaluate("window.personalPilotSawLoading"), true);
  await evaluate("navigator.serviceWorker.ready.then(() => true)");
  await page.send("Page.reload");
  await see("Capture inbox");
  if (signature) {
    await proveRepeatOpening({ evaluate, poll, key });
    await page.send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
    await page.send("Page.reload");
    await see("Capture inbox");
    assert.equal(await evaluate("navigator.onLine"), false);
    await proveRepeatOpening({ evaluate, poll, key });
    await page.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    console.log("PASS first opening, short repeat, offline repeat and Escape dismissal");
    await proveSignatureControls({ evaluate, poll, click, key, fill, viewport, screenshot, send: (...args) => page.send(...args) });
    console.log("PASS opening Off persists, replay, Skip and reduced-motion still");
  }
  await poll(async () => assert.equal(await evaluate("Boolean(navigator.serviceWorker.controller)"), true));
  await screenshot("empty-today");
  if (releaseManifest.audio === false) {
    await evaluate(`localStorage.setItem("lifeos-personal-voice-v1", JSON.stringify({
      enabled:true, microphone:true, morning:true, evening:true, focus:true, privacy:false
    }))`);
    await click("Open ATLAS Commands");
    await see("Audio and microphone access are paused in this release.");
    await click("Read briefing");
    await see("Response ready in text.");
    assert.equal(await evaluate('Boolean(document.querySelector("dialog[open]")?.innerText.match(/Push to talk|Listen to response|Request local language pack/))'), false);
    assert.deepEqual(await evaluate("({calls:echoPilot.utterances.length, checks:echoPilot.recognitionChecks.length, packs:echoPilot.installs})"),
      {calls:0, checks:0, packs:0});
    await click("Close");
    console.log("PASS packaged ATLAS typed briefing with speech and microphone fenced despite saved opt-ins");
  }
  if (echo) await proveEchoEmpty({ evaluate, poll, click, see, key, fill, screenshot, viewport, inventory, selector });
  if (recoveryOnly) {
    await click("Settings");
    await selectBackup(recoveryFixture);
    await fill('input[autocomplete="off"][type="password"]', "Synthetic Horizon archive only");
    await click("Inspect backup");
    await see("Restored workspace verified");
    await click("Open restored workspace");
    await see("Capture inbox");
    const backupDir = join(profile, "sentinel-recovery");
    await mkdir(backupDir);
    await runRecoveryCycles({ click, see, fill, evaluate, poll, selector, inventory, backupDir, selectBackup,
      selectDownloadDirectory, waitForBackupDownload, recoveryCycles, recoveryOnly });
    const source = await selector();
    const sourceRows = await inventory(source.active);
    await click("Settings");
    await selectBackup(recoveryFixture);
    await fill('input[autocomplete="off"][type="password"]', "Synthetic Horizon archive only");
    await evaluate(deferNextBackupRead);
    await evaluate('document.querySelector(\'input[type="file"][accept*=".lifeos"]\').dataset.sentinelRetired = ""');
    await click("Inspect backup");
    await see("Checking the selected backup…");
    const originalTab = targetId;
    const secondTab = (await browser.send("Target.createTarget", { url: "about:blank" })).targetId;
    await attach(secondTab);
    await page.send("Page.navigate", { url: manifestId });
    await see("Capture inbox");
    await click("Settings");
    await click("Return to previous workspace");
    await click("Confirm return");
    await poll(async () => assert.equal((await selector()).active, source.previous));
    await attach(originalTab);
    await poll(async () => assert.equal(await evaluate('Boolean(document.querySelector("[data-sentinel-retired]"))'), false));
    await evaluate("window.sentinelFinishRead()");
    assert.equal(await evaluate('document.body.innerText.includes("Restored workspace verified")'), false);
    assert.equal((await selector()).active, source.previous);
    await click("Settings");
    await click("Return to previous workspace");
    await click("Confirm return");
    await poll(async () => assert.equal((await selector()).active, source.active));
    assert.deepEqual(await inventory(source.active), sourceRows);
    await browser.send("Target.closeTarget", { targetId: secondTab });
    console.log("PASS delayed inspection retired after another window changed the active workspace");
    assert.deepEqual(outside, []);
    assert.deepEqual(exceptions, []);
    console.log("PASS isolated recovery stress with no external requests or browser exceptions");
  } else if (motionMatrix) {
    await click("Settings");
    const openingPicker = 'select:has(option[value="automatic"])';
    const cases = [
      { name: "no-glass", mode: "full" },
      { name: "no-glass-repeat", mode: "full" },
      { name: "bright-high-glass", mode: "full", photo: "bright", opacity: 86 },
      { name: "busy-low-glass", mode: "full", photo: "busy", opacity: 66 },
      { name: "busy-low-glass-recorded", mode: "full", recorded: true },
      { name: "busy-short", mode: "short" },
      { name: "busy-short-repeat", mode: "short" },
      { name: "busy-reduced", mode: "short", reduced: true },
    ];
    for (const entry of cases) {
      if (entry.photo) {
        const image = await evaluate(`(() => {
          const canvas = document.createElement("canvas"); canvas.width = 1366; canvas.height = 768;
          const ctx = canvas.getContext("2d");
          ctx.fillStyle = "#fff0b3"; ctx.fillRect(0, 0, canvas.width, canvas.height);
          if (${JSON.stringify(entry.photo)} === "busy") {
            for (let y = 0; y < canvas.height; y += 24) for (let x = 0; x < canvas.width; x += 24) {
              ctx.fillStyle = "hsl(" + ((x * 11 + y * 37) % 360) + " 90% 46%)";
              ctx.fillRect(x, y, 24, 24);
            }
          }
          return canvas.toDataURL("image/png").split(",")[1];
        })()`);
        const path = join(profile, "motion-" + entry.photo + ".png");
        await writeFile(path, Buffer.from(image, "base64"), { flag: "wx" });
        const priorImage = await evaluate('document.querySelector(".aurora-wallpaper img")?.currentSrc');
        await selectFile(path, 'input[type="file"][accept^="image/"]');
        await poll(async () => {
          const image = await evaluate('(() => { const item = document.querySelector(".aurora-wallpaper img"); return [item?.currentSrc, item?.naturalWidth]; })()');
          assert.notEqual(image[0], priorImage);
          assert.equal(image[1], 1366);
        });
        await click("Wallpaper glass");
        await evaluate('document.querySelector(".aurora-studio details").open = true');
        await fill('input[aria-label="Card opacity"]', String(entry.opacity));
        await fill('input[aria-label="Blur"]', "6");
        await fill('input[aria-invalid][maxlength="7"]', "#9d3708");
      }
      await fill(openingPicker, entry.mode);
      await page.send("Emulation.setEmulatedMedia", { features: entry.reduced ? [{ name: "prefers-reduced-motion", value: "reduce" }] : [] });
      await evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
      if (entry.recorded) await recorder.start(page, entry.name);
      if (entry.mode === "short" && !entry.reduced) {
        if (await evaluate("Boolean(" + match("Save appearance") + ")")) {
          await click("Save appearance");
          await see("Appearance saved on this browser.");
        }
        await page.send("Page.reload");
        await poll(async () => assert.equal(await evaluate('document.querySelector("[data-signature-film]")?.dataset.signatureFilm'), "short"));
      } else await click("Replay opening");
      const mode = entry.reduced ? "still" : entry.mode;
      const sample = await evaluate(`new Promise(resolve => {
        let stage, previous, gaps = [], longTasks = [];
        const observed = new PerformanceObserver(list => longTasks.push(...list.getEntries().map(t => Math.round(t.duration))));
        observed.observe({ type:"longtask" });
        const deadline = performance.now() + 9000;
        function frame(now) {
          stage ??= document.querySelector("[data-signature-film]");
          if (stage && !stage.isConnected || now >= deadline) {
            observed.disconnect();
            const sorted = gaps.sort((a,b) => a-b);
            resolve({ mode:stage?.dataset.signatureFilm, frames:sorted.length, p95:sorted[Math.floor(sorted.length*.95)], max:sorted.at(-1), longTasks });
          } else if (stage && stage.dataset.signatureFilm === "still") {
            observed.disconnect();
            resolve({mode:"still", animations:stage.getAnimations({subtree:true}).length});
          } else {
            if (stage && previous !== undefined) gaps.push(now - previous);
            if (stage) previous = now;
            requestAnimationFrame(frame);
          }
        }
        requestAnimationFrame(frame);
      })`);
      assert.equal(sample.mode, mode);
      if (entry.reduced) { assert.equal(sample.animations, 0); await click("Skip opening"); }
      else assert.ok(sample.frames >= 12);
      if (entry.recorded) await recorder.finish(page);
      console.log(JSON.stringify({ sentinelMotion: entry.name, ...sample }));
      await click("Settings");
    }
    assert.deepEqual(outside, []);
    assert.deepEqual(exceptions, []);
  } else if (echoAuto) {
    await proveScheduledEcho({ evaluate, click, see, poll, reload: () => page.send("Page.reload") });
    assert.deepEqual(outside, []);
    assert.deepEqual(exceptions, []);
    assert.deepEqual(contentPolicyViolations, []);
  } else if (echoNative) {
    await proveNativeEcho({ evaluate, click, see, poll, screenshot, key });
    assert.deepEqual(outside, []);
    assert.deepEqual(exceptions, []);
    assert.deepEqual(contentPolicyViolations, []);
  } else if (startupSamples) {
    if (openingOff) {
      await click("Settings");
      await fill('select:has(option[value="automatic"])', "off");
      await click("Save appearance");
      await poll(async () => assert.equal(await evaluate('[...document.querySelectorAll("button")].find(button => button.textContent === "Save appearance")?.disabled'), true));
      await click("Dashboard");
    }
    await stopServer();
    const samples = [];
    for (let i = 0; i < startupSamples; i++) {
      await stopChrome();
      await startChrome();
      await attach((await browser.send("Target.createTarget", { url: "about:blank" })).targetId);
      await page.send("Performance.enable");
      await page.send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
        const audit = window.startupAudit = { longTasks: [], frames: 0, indexedDbOpens: 0 };
        const open = indexedDB.open.bind(indexedDB);
        indexedDB.open = (...args) => {
          const request = open(...args);
          audit.indexedDbOpens++;
          request.addEventListener("success", () => { audit.lastIndexedDbOpen = Math.round(performance.now()); }, { once: true });
          return request;
        };
        new PerformanceObserver(list => {
          audit.longTasks.push(...list.getEntries().map(entry => Math.round(entry.duration)));
        }).observe({ type: "longtask", buffered: true });
        const observer = new MutationObserver(records => {
          for (const record of records) for (const node of record.addedNodes)
            if (node.nodeName === "IFRAME" && node.src.endsWith("/connector-frame.html")) audit.frames++;
          const ready = document.querySelector("main")?.innerText.includes("Capture inbox") &&
            document.querySelector("main")?.innerText.includes("Edit dashboard");
          if (ready) {
            observer.disconnect();
            audit.domReady = performance.now();
            requestAnimationFrame(() => requestAnimationFrame(() => { audit.ready = performance.now(); }));
          }
        });
        observer.observe(document, { childList: true, subtree: true });
      })()` });
      await page.send("Page.navigate", { url: manifestId });
      const measurement = await poll(async () => {
        const entry = await evaluate(`(() => {
          const audit = window.startupAudit;
          if (!audit?.ready) return;
          const resources = performance.getEntriesByType("resource").filter(entry => entry.startTime <= audit.ready);
          return { ms: Math.round(audit.ready), domReadyMs: Math.round(audit.domReady),
            paintWaitMs: Math.round(audit.ready - audit.domReady), longTasks: audit.longTasks, frames: audit.frames,
            eagerConnectors: resources.filter(entry => /ConnectedWidgetView|connector-frame|transport-/.test(entry.name)).length,
            eagerPrime: resources.filter(entry => /PersonalMorningBrief|PrimeContextSummary|usePrimeDate-|RollingPlanning/.test(entry.name)).length,
            eagerEcho: resources.filter(entry => /EchoHub-/.test(entry.name)).length,
            scripts: resources.filter(entry => new URL(entry.name).pathname.endsWith(".js")).length,
            openingRequestedBeforeReady: resources.filter(entry => /OpeningFilm/.test(entry.name)).length,
            indexedDbOpens: audit.indexedDbOpens, lastIndexedDbOpenMs: audit.lastIndexedDbOpen,
            navigationResponseMs: Math.round(performance.getEntriesByType("navigation")[0]?.responseEnd ?? 0) };
        })()`);
        assert.ok(entry, "Dashboard and editor action become visible offline");
        return entry;
      });
      assert.equal(measurement.frames + measurement.eagerConnectors + measurement.eagerPrime + measurement.eagerEcho, 0);
      assert.equal(await evaluate("Boolean(navigator.serviceWorker.controller)"), true);
      const { metrics } = await page.send("Performance.getMetrics");
      const measuredMs = name => Math.round(1000 * (metrics.find(item => item.name === name)?.value ?? 0));
      samples.push({ ...measurement, scriptMs: measuredMs("ScriptDuration"),
        layoutAndStyleMs: measuredMs("LayoutDuration") + measuredMs("RecalcStyleDuration"),
        heapBytesAtReady: metrics.find(item => item.name === "JSHeapUsedSize")?.value });
    }
    assert.deepEqual(outside, []);
    assert.deepEqual(exceptions, []);
    assert.deepEqual(contentPolicyViolations, []);
    console.log(JSON.stringify({ browser: version.Browser, release: releaseManifest.id, openingOff, samples }));
  } else if (horizonLive) {
    await runHorizonPilot({ live: true, click, see, evaluate, poll, fill, selector, inventory, viewport, screenshot,
      reload: () => page.send("Page.reload"),
      changeNetwork: offline => page.send("Network.emulateNetworkConditions",
        { offline, latency: 0, downloadThroughput: offline ? 0 : -1, uploadThroughput: offline ? 0 : -1 }),
      openArticle: async () => {
        const source = await evaluate(`(() => {
          const link = document.querySelector('[data-widget="news"] ul a');
          link.focus();
          return link.href;
        })()`);
        const existing = new Set((await browser.send("Target.getTargets")).targetInfos.map(target => target.targetId));
        newWindowRequest = undefined;
        await key("Enter");
        const article = await poll(async () => {
          assert.equal(newWindowRequest?.url, source);
          assert.equal(newWindowRequest?.userGesture, true);
          const open = (await browser.send("Target.getTargets")).targetInfos.find(target =>
            target.type === "page" && !existing.has(target.targetId) &&
            (target.url === source || target.url.startsWith(new URL(source).origin + "/")));
          assert.ok(open, "The original article opens in its own tab");
          return open;
        });
        await browser.send("Target.closeTarget", { targetId: article.targetId });
      },
    });
    assert.ok(outside.every(item => ["https:https://api.open-meteo.com", "https:https://www.nasa.gov",
      "https:https://science.nasa.gov"].includes(item)));
    assert.deepEqual(exceptions, []);
    assert.deepEqual(contentPolicyViolations, []);
    console.log(JSON.stringify({ browser: version.Browser, mainTargetExternalRequests: outside.length, exceptions: exceptions.length }));
    console.log("PASS live provider verification and no unexpected external destinations");
  } else {
    await runOfflinePilot();
  }
  async function runOfflinePilot() {
  const appearance = await appearancePilot();
  if (signature) {
    await recorder.start(page, "signature-controls");
    await proveSignatureInteractions({ evaluate, poll, click, screenshot, send: (...args) => page.send(...args) });
    await recorder.finish(page);
  }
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
  const initialWorkspace = (await selector()).active;
  await poll(async () => assert.ok((await inventory(initialWorkspace)).some(row =>
    row.collection === "tasks" && row.value.record.title === "Synthetic outline task")));
  console.log("PASS linked weekly focus and task");
  await click("Tasks");
  await click("Standalone");
  await fill('input[placeholder="Add a task..."]', "Synthetic standalone task");
  await click("Add");
  await see("Synthetic standalone task");
  await click("Complete Synthetic standalone task");
  if (signature) await see("Task completion saved");
  await click("Mark Synthetic standalone task incomplete");
  await poll(async () => assert.ok(await evaluate("Boolean(" + match("Complete Synthetic standalone task") + ")")));
  if (signature) await poll(async () => assert.equal(await evaluate('Boolean(document.querySelector(".signature-commit"))'), false));
  console.log("PASS standalone task created, completed and reopened");
  await click("Habits");
  await fill('input[placeholder="e.g. Read 30 minutes"]', "Synthetic reading");
  await click("Select Every Day");
  await click("Add Habit");
  await see("Synthetic reading");
  await poll(async () => assert.ok((await inventory(initialWorkspace)).some(row =>
    row.collection === "habit-definitions" && row.value.record.name === "Synthetic reading")));
  const today = await evaluate('new Intl.DateTimeFormat("sv-SE").format(new Date())');
  const habitDay = match("Synthetic reading, " + today);
  await click("Synthetic reading, " + today);
  await poll(async () => assert.equal(await evaluate(habitDay + '?.getAttribute("aria-pressed")'), "true"));
  await poll(async () => assert.ok((await inventory(initialWorkspace)).some(row => row.collection === "habit-completions")));
  if (signature) await see("Habit completion saved");
  await click("Synthetic reading, " + today);
  await poll(async () => assert.equal(await evaluate(habitDay + '?.getAttribute("aria-pressed")'), "false"));
  await poll(async () => assert.ok(!(await inventory(initialWorkspace)).some(row => row.collection === "habit-completions")));
  if (signature) await poll(async () => assert.equal(await evaluate('Boolean(document.querySelector(".signature-commit"))'), false));
  console.log("PASS habit recorded and reversed through the weekly tracker");
  if (echo) {
    await page.send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
    await proveEchoPopulated({ evaluate, click, fill, see, key, inventory, selector, screenshot });
    await page.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  }
  await evaluate(match("Open Quick Capture") + ".focus()");
  await click("Open Quick Capture");
  await see("Quick Capture");
  assert.equal(await evaluate("document.activeElement.id"), "quick-capture-text");
  for (const modifier of [0, 8]) for (let n = 0; n < 5; n++) {
    await key("Tab", modifier);
    assert.ok(await evaluate('document.activeElement?.closest("dialog[open]") !== null'));
  }
  await key("Escape");
  await poll(async () => assert.equal(await evaluate('document.activeElement?.getAttribute("aria-label")'), "Open Quick Capture"));
  await click("Open Quick Capture");
  await fill("#quick-capture-text", "Synthetic capture for backup");
  await click("Capture");
  await click("Dashboard");
  await see("Synthetic capture for backup");
  console.log("PASS Quick Capture keyboard containment, Escape, focus restoration and persisted capture");
  await captureOverview();
  await click("ATLAS brief");
  await see("ATLAS morning brief");
  await see("Synthetic outline task");
  await see("Synthetic reading");
  await click("Refresh brief");
  console.log("PASS synthetic habit and deterministic ATLAS brief");
  if (prime) await runPrimePilot({ click, see, fill, evaluate, key, poll, viewport, screenshot, inventory, selector });
  if (evolution) await runEvolutionPilot({ click, see, fill, evaluate, poll, viewport, screenshot, inventory, selector,
    changeNetwork: offline => page.send("Network.emulateNetworkConditions",
      { offline, latency: 0, downloadThroughput: offline ? 0 : -1, uploadThroughput: offline ? 0 : -1 }) });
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
  if (signature) await recorder.start(page, "signature-confirmed-completion");
  await click("Complete Task");
  await see("Capture inbox");
  if (signature) {
    await see("Task completion saved");
    await screenshot("signature-confirmed-completion");
    await delay(950);
    await recorder.finish(page);
  }
  await page.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  console.log("PASS loaded offline Focus and canonical task completion");
  const startup = performance.now();
  await page.send("Page.reload", { ignoreCache: true });
  await see("Capture inbox");
  const reloadMs = Math.round(performance.now() - startup);
  const original = await selector();
  const backedUp = await inventory(original.active);
  assert.ok(backedUp.some(row => row.collection === "captures" && row.value.capture.text === "Synthetic capture for backup"));
  assert.ok(backedUp.some(row => row.collection === "tasks" && row.value.record.title === "Synthetic standalone task" && !row.value.record.completed));
  const history = backedUp.filter(row => row.collection === "execution-history").map(row => row.value.record);
  assert.equal(history.filter(row => row.type === "task_completed" && row.entityId === Number(focusId)).length, 1);
  const focusEvents = history.filter(row => row.type === "system" && row.metadata?.eventKind === "focus_session_completed" && row.entityId === Number(focusId));
  assert.equal(focusEvents.length, 1);
  assert.equal(focusEvents[0].xpAwarded, 0);
  const xp = history.reduce((total, row) => total + row.xpAwarded, 0);
  assert.ok(xp > 0, "Task completion awarded History-derived XP");
  await verifyXP(xp);
  await click("Settings");
  await see("Offline app files are ready.");
  await fill('label:has(input) input:not([type])', "Synthetic backed-up profile");
  await click("Save profile");
  await see("Profile saved on this device.");
  const archiveSource = await inventory(original.active);
  const password = "Synthetic pilot archive only";
  await fill('input[autocomplete="new-password"]', password);
  const backupPath = await waitForBackupDownload(downloads, async () => {
    await click("Download protected backup");
    await see("Backup download started.");
  });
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
  await poll(async () => assert.ok(await evaluate('!document.querySelector("input[type=file]").disabled')));
  await selectBackup(backupPath);
  await fill('input[autocomplete="off"][type="password"]', password);
  assert.equal(await evaluate(`(() => {
      const file = document.querySelector('input[type="file"][accept*=".lifeos"]');
    return file.files[0]?.size === ${Buffer.byteLength(protectedText)} && file.form.checkValidity();
  })()`), true);
  await click("Inspect backup");
  await see("Restored workspace verified");
  assert.deepEqual(await selector(), original);
  let echoCancelsBeforeSwitch;
  if (echo) {
    await click("Unmute voice");
    await click("Test voice");
    await poll(async () => assert.equal(await evaluate("window.speechSynthesis.speaking"), true));
    echoCancelsBeforeSwitch = await evaluate("window.echoPilot.cancelled");
  }
  await click("Open restored workspace");
  const restored = await poll(async () => {
    const selection = await selector();
    assert.notEqual(selection.active, original.active);
    assert.equal(selection.previous, original.active);
    return selection;
  });
  if (echo) {
    assert.equal(await evaluate("window.speechSynthesis.speaking"), false);
    assert.ok(await evaluate("window.echoPilot.cancelled") > echoCancelsBeforeSwitch);
    console.log("PASS ECHO cancelled playback on protected workspace activation");
  }
  await page.send("Page.reload", { ignoreCache: true });
  await see("Capture inbox");
  assert.deepEqual(await selector(), restored);
  await verifyXP(xp);
  const restoredRows = await inventory(restored.active);
  if (prime) {
    const primeInputs = rows => rows.find(row => row.collection === "atlas-planning-inputs")?.value;
    assert.equal(primeInputs(restoredRows).owner, "local:" + restored.active);
    assert.equal(primeInputs(restoredRows).revision, 1);
    assert.deepEqual(primeInputs(restoredRows).inputs, primeInputs(archiveSource).inputs);
    await click("ATLAS brief");
    await see("Goal feasibility");
    await see("50 min reserved");
    assert.ok(!(await evaluate("document.body.innerText")).includes("Temporary plan"));
  }
  function verifyRestoredRecords(rows) {
    for (const domain of ["life-goals", "monthly-outcomes", "weekly-focuses", "tasks", "habit-definitions", "execution-history", "profiles"]) {
      const records = rows => rows.filter(row => row.collection === domain).sort((a, b) => a.value.order - b.value.order).map(row => {
        if (domain !== "profiles") return row.value.record;
        const preferences = { ...row.value.record };
        delete preferences.xp;
        delete preferences.level;
        return preferences;
      });
      assert.ok(records(archiveSource).length > 0, domain);
      assert.deepEqual(records(rows), records(archiveSource), domain);
    }
  }
  verifyRestoredRecords(restoredRows);
  await click("Settings");
  await click("Return to previous workspace");
  await click("Confirm return");
  await poll(async () => assert.equal((await selector()).active, original.active));
  await page.send("Page.reload", { ignoreCache: true });
  await see("Capture inbox");
  assert.equal((await selector()).active, original.active);
  assert.deepEqual(await inventory(original.active), originalAfterBackup);
  if (appearance) {
    assert.deepEqual(await savedAppearance(), appearance);
    await verifyWallpaperLayer();
  }
  console.log("PASS derived XP, protected download, incorrect password rejection, verified candidate, activation, reload and exact original preservation");
  if (rehearseMigration) {
    assert.ok(portableAppearance);
    const separateOrigin = createServer(serveArtifacts);
    await new Promise((resolve, reject) => {
      separateOrigin.once("error", reject);
      separateOrigin.listen(0, "127.0.0.1", resolve);
    });
    const originalTarget = targetId;
    let destinationTarget;
    try {
      const url = "http://127.0.0.1:" + separateOrigin.address().port + base;
      destinationTarget = (await browser.send("Target.createTarget", { url: "about:blank" })).targetId;
      await attach(destinationTarget, new URL(url).origin);
      await page.send("Page.navigate", { url });
      await see("Welcome to LifeOS");
      await click("Start fresh");
      await see("Capture inbox");
      const empty = await selector();
      assert.notEqual(empty.active, original.active);
      assert.ok(!(await inventory(empty.active)).some(row => row.collection === "captures" || row.collection === "tasks"));
      assert.equal(await savedAppearance(), undefined);
      await click("Settings");
      await selectBackup(backupPath);
      await fill('input[autocomplete="off"][type="password"]', password);
      await click("Inspect backup");
      await see("Restored workspace verified");
      assert.deepEqual(await selector(), empty);
      await click("Open restored workspace");
      await see("Capture inbox");
      verifyRestoredRecords(await inventory((await selector()).active));
      await click("Settings");
      await selectFile(portableAppearance, 'input[type="file"][accept^=".json"]');
      await see("Profile loaded into preview.");
      await click("Dark");
      await click("Save appearance");
      await see("Appearance saved on this browser.");
      const imported = await savedAppearance();
      assert.deepEqual(imported.photoDigest, appearance.photoDigest);
      await page.send("Page.reload");
      await see("Capture inbox");
      assert.deepEqual(await savedAppearance(), imported);
      await verifyWallpaperLayer();
      await screenshot("ascend-separate-origin");
    } finally {
      if (destinationTarget) await browser.send("Target.closeTarget", { targetId: destinationTarget });
      await attach(originalTarget);
      const closed = new Promise(resolve => separateOrigin.close(resolve));
      separateOrigin.closeAllConnections();
      await closed;
    }
    assert.deepEqual(await inventory(original.active), originalAfterBackup);
    assert.deepEqual(await savedAppearance(), appearance);
    console.log("PASS protected synthetic workspace and separate wallpaper profile moved across origins without changing the source");
  }
  for (const width of [320, 390, 430, 768, 1024, 1366, 1920]) {
    await page.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: false });
    await page.send("Emulation.setEmulatedMedia", { features: [
      { name: "prefers-color-scheme", value: "dark" }, { name: "prefers-reduced-motion", value: "reduce" },
    ] });
    if (width < 1024) {
      const navigationButton = match("Open navigation menu");
      assert.ok(await evaluate(navigationButton + ".getBoundingClientRect().height >= 44"));
      assert.equal(await evaluate("parseFloat(getComputedStyle(" + navigationButton + ").transitionDuration) < 0.001"), true);
    }
    if (width < 1024 && await evaluate("Boolean(" + match("Open navigation menu") + ")")) await click("Open navigation menu");
    await click("Settings");
    for (const [theme, expected] of [["Light", "light"], ["Dark", "dark"], ["System", "dark"], ["Light", "light"]]) {
      await click(theme);
      await poll(async () => {
        assert.equal(await evaluate("document.documentElement.dataset.theme"), expected);
        assert.equal(await evaluate(match(theme) + '.getAttribute("aria-pressed")'), "true");
      });
      assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth"), width + "px settings overflow");
      if (appearance && expected === "dark") await verifyWallpaperLayer();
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
  if (appearance) {
    await click("Settings");
    await click("Dark");
    await verifyWallpaperLayer();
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
  await page.send("Page.reload");
  await see("Capture inbox");
  assert.deepEqual(await inventory(original.active), originalAfterBackup);
  console.log("PASS simulated selector-open failure and recovery without data changes");

  // Browser-managed install, with an isolated test-profile identity.
  await poll(async () => assert.equal(await evaluate("Boolean(navigator.serviceWorker.controller)"), true));
  const installability = await page.send("Page.getInstallabilityErrors");
  assert.deepEqual(installability.installabilityErrors, []);
  try {
    await installedAppCommand("install", { manifestId, installUrlOrBundleUrl: manifestId });
    nativeInstalled = true;
    await installedAppCommand("getOsAppState", { manifestId });
  } catch (error) {
    console.log("Native install unavailable: " + error.message);
  }

  const runningPid = chrome.pid;
  await stopServer();
  assert.equal(server.listening, false);
  await assert.rejects(fetch(manifestId, { signal: AbortSignal.timeout(1000) }), "Launcher must be offline");
  await stopChrome();
  await startChrome();
  cacheResponses.clear();
  assert.notEqual(chrome.pid, runningPid);
  await attach((await browser.send("Target.createTarget", { url: "about:blank" })).targetId);
  if (nativeInstalled) {
    await attach((await installedAppCommand("launch", { manifestId })).targetId);
    await see("Capture inbox");
    assert.equal(await evaluate('matchMedia("(display-mode: standalone)").matches'), true);
  } else {
    await page.send("Page.navigate", { url: manifestId });
    await see("Capture inbox");
  }
  const coldStartMs = await evaluate("Math.round(performance.now())");
  await page.send("Page.reload");
  await see("Capture inbox");
  assert.equal(await evaluate("Boolean(navigator.serviceWorker.controller)"), true);
  assert.equal((await selector()).active, original.active);
  assert.deepEqual(await inventory(original.active), originalAfterBackup);
  const offlineShell = await evaluate(`(async () => {
    const name = (await caches.keys()).find(name => name.startsWith("lifeos-personal-shell:"));
    const cache = await caches.open(name);
    const marker = new URL(".lifeos-channel", location.href).href;
    return { resources: (await cache.keys()).filter(request => request.url !== marker).length,
      channel: await (await cache.match(marker))?.text() };
  })()`);
  const { resources } = offlineShell;
  assert.equal(offlineShell.channel, releaseManifest.connectors === false ? releaseManifest.channel : undefined);
  assert.equal(resources, Object.keys(JSON.parse(assets.get(base + "personal-release.json")).files).length);
  await verifyXP(xp);
  if (prime) {
    await click("ATLAS brief");
    await see("50 min reserved");
    assert.ok([...cacheResponses].some(path => path.includes("/PersonalMorningBrief-")));
    console.log("PASS Prime cold startup and planning input hydration with the local server stopped");
    if (evolution) {
      await evaluate(`[...document.querySelectorAll("summary")].find(entry =>
        entry.textContent === "Rolling plan and preferences").click()`);
      await see("Seven-day plan");
      await see("Shorter-work preference is saved and turned off.");
      assert.ok([...cacheResponses].some(path => path.includes("/RollingPlanning-")));
      console.log("PASS Evolution reads rolling capacity and preference with the local server stopped");
    }
  }
  await click("Reviews");
  await see("Reviews");
  await click("Focus");
  await poll(async () => assert.deepEqual(
    await evaluate('[...document.querySelectorAll("#focus-task option")].filter(option => option.value).map(option => option.textContent)'),
    ["Synthetic standalone task"], "Only the reopened task is eligible offline"));
  await click("Leave Focus Mode");
  await click("Planning");
  await click("New Goal");
  await fill('input[placeholder="Get into MIT"]', "Synthetic goal created after cold startup");
  await click("Create Goal");
  await see("Synthetic goal created after cold startup");
  await poll(async () => assert.ok((await inventory(original.active)).some(row =>
    row.collection === "life-goals" && row.value.record.title === "Synthetic goal created after cold startup")));
  for (const route of ["Statistics", "Reviews", "LocalFocusApplication"]) {
    assert.ok([...cacheResponses].some(path => path.startsWith(base + "assets/" + route + "-")),
      "Service worker must supply the offline " + route + " chunk");
  }
  await click("Tasks");
  await fill('input[placeholder="Add a task..."]', "Synthetic focus across update");
  await click("Add");
  await see("Synthetic focus across update");
  await click("Focus");
  const updateFocusTask = await poll(async () => {
    const id = await evaluate('[...document.querySelectorAll("#focus-task option")].find(el => el.innerText === "Synthetic focus across update")?.value');
    assert.ok(id);
    return id;
  });
  await fill("#focus-task", updateFocusTask);
  await click("Start Focus");
  await seeRunningFocus();
  console.log("PASS " + (nativeInstalled ? "installed standalone" : "browser-tab") +
    " cold startup with the local server stopped, offline lazy pages, XP and new local planning");

  await startServer();
  const initial = JSON.parse(assets.get(base + "personal-release.json"));
  const worker = assets.get(base + "service-worker.js").toString("utf8");
  const body = worker.slice(worker.indexOf("\n") + 1);
  const hash = bytes => createHash("sha256").update(bytes).digest("hex");
  function serveVersion(label, { schema = initial.schema, wrongDigest = false } = {}) {
    const nextHtml = Buffer.from(html.toString().replace('id="root"', 'id="root" data-pilot-version="' + label + '"'));
    const next = { ...initial, schema, id: hash(label + initial.id),
      files: { ...initial.files, "index.html": wrongDigest ? "0".repeat(64) : hash(nextHtml) } };
    assets.set(base, nextHtml);
    assets.set(base + "index.html", nextHtml);
    assets.set(base + "service-worker.js", Buffer.from("const RELEASE = " + JSON.stringify(next) + ";\n" + body));
    return next.id;
  }
  async function requestUpdate() {
    await evaluate(`(async () => {
      const reg = await navigator.serviceWorker.getRegistration();
      window.personalPilotWorkerState = "";
      reg.addEventListener("updatefound", () => {
        const worker = reg.installing;
        if (worker) worker.addEventListener("statechange", () => { window.personalPilotWorkerState = worker.state; });
      }, { once: true });
      await reg.update();
    })()`);
  }
  async function verifyRejectedUpdate() {
    await requestUpdate();
    await poll(async () => assert.equal(await evaluate("window.personalPilotWorkerState"), "redundant"));
    assert.equal(await evaluate("navigator.serviceWorker.getRegistration().then(registration => registration.waiting === null)"), true);
    assert.equal(await evaluate('document.getElementById("root").dataset.pilotVersion ?? ""'), "");
    assert.ok(await evaluate(`caches.keys().then(keys => keys.some(key => key.endsWith(${JSON.stringify(initial.id)})))`));
  }
  serveVersion("bad-digest", { wrongDigest: true });
  await verifyRejectedUpdate();
  serveVersion("bad-schema", { schema: initial.schema + 1 });
  await verifyRejectedUpdate();
  console.log("PASS invalid and incompatible browser updates left the working shell active");

  const primary = targetId;
  const second = (await browser.send("Target.createTarget", { url: "about:blank" })).targetId;
  await attach(second);
  await page.send("Page.navigate", { url: manifestId });
  await see("Capture inbox");
  assert.equal(await evaluate('document.getElementById("root").dataset.pilotVersion ?? ""'), "");
  await click("Settings");
  await see("Personal settings");
  await evaluate(`new Promise((resolve, reject) => {
    const open = indexedDB.open(${JSON.stringify("lifeos-universal-local-" + original.active)});
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction("records", "readwrite");
      const deadline = Date.now() + 10000;
      const keepBusy = () => {
        if (window.personalPilotReleaseWrite || Date.now() > deadline) return;
        tx.objectStore("records").get(["profiles", "current"]).onsuccess = keepBusy;
      };
      tx.oncomplete = () => db.close();
      keepBusy();
      resolve();
    };
  })`);
  await fill('label:has(input) input:not([type])', "Synthetic profile saved during update");
  await click("Save profile");
  await see("Saving…");
  let nextRelease = releaseManifest;
  let nextId;
  if (exactUpdate) {
    for (const [name, bytes] of exactUpdate.files) assets.set(name, bytes);
    nextRelease = exactUpdate.release;
    nextId = nextRelease.id;
  } else nextId = serveVersion("updated");
  const checkingUpdate = performance.now();
  await requestUpdate();
  const updateWaiting = "navigator.serviceWorker.getRegistration().then(registration => Boolean(registration.waiting))";
  await poll(async () => assert.equal(await evaluate(updateWaiting), true));
  await see("An update is ready");
  if (releaseManifest.channel) {
    await see("Ready to install " + nextRelease.version);
    await see(nextRelease.notes[0]);
    console.log("Verified waiting release and notes shown after " + Math.round(performance.now() - checkingUpdate) + " ms");
  }
  assert.equal(await evaluate('document.getElementById("root").dataset.pilotVersion ?? ""'), "");
  await evaluate("window.personalPilotReleaseWrite = true");
  await see("Profile saved on this device.");
  const latest = await inventory(original.active);
  await browser.send("Target.closeTarget", { targetId: second });
  await attach(primary);
  assert.equal(await evaluate(updateWaiting), true);
  assert.equal(await evaluate('document.getElementById("root").dataset.pilotVersion ?? ""'), "");
  await seeRunningFocus();
  await stopChrome();
  await stopServer();
  await startChrome();
  await attach((await browser.send("Target.createTarget", { url: "about:blank" })).targetId);
  if (nativeInstalled) await attach((await installedAppCommand("launch", { manifestId })).targetId);
  else await page.send("Page.navigate", { url: manifestId });
  await see("Capture inbox");
  if (exactUpdate) {
    await click("Settings");
    await see("Running version " + nextRelease.version);
    console.log("PASS exact packaged update " + initial.id + " → " + nextId);
  } else assert.equal(await evaluate('document.getElementById("root").dataset.pilotVersion'), "updated");
  if (signature) {
    await delay(500);
    assert.equal(await evaluate('Boolean(document.querySelector("[data-signature-film]"))'), false, "Recovering Focus suppresses the opening");
  }
  assert.ok(await evaluate(`caches.keys().then(keys => keys.some(key => key.endsWith(${JSON.stringify(nextId)})))`));
  assert.deepEqual(await inventory(original.active), latest);
  if (appearance) {
    assert.deepEqual(await savedAppearance(), appearance);
    await verifyWallpaperLayer();
  }
  const latestXp = latest.filter(row => row.collection === "execution-history").reduce((total, row) => total + row.value.record.xpAwarded, 0);
  await verifyXP(latestXp);
  await click("Focus");
  await see("Synthetic focus across update");
  await seeRunningFocus();
  await click("End Session");
  await see("Some elapsed time could not be measured");
  await key("Escape");
  assert.deepEqual(await inventory(original.active), latest);
  const storage = await evaluate("navigator.storage.estimate()");
  console.log("PASS update waited for both clients and the pending save, then reopened offline with unchanged data");
  if (process.argv.includes("--nexus") || horizon || prime) {
    assert.deepEqual(outside, []);
    const backupDir = join(profile, "nexus-backups");
    await mkdir(backupDir);
    await selectDownloadDirectory(backupDir);
    await startServer();
    const applyUpdate = async () => {
      const label = prime ? "prime-layout" : horizon ? "horizon-layout" : "nexus-layout";
      const id = serveVersion(label);
      await requestUpdate();
      await poll(async () => assert.equal(await evaluate(updateWaiting), true));
      await stopChrome();
      await stopServer();
      await startChrome();
      await attach((await browser.send("Target.createTarget", { url: "about:blank" })).targetId);
      await selectDownloadDirectory(backupDir);
      await page.send("Page.navigate", { url: manifestId });
      await see("Today overview");
      assert.equal(await evaluate('document.getElementById("root").dataset.pilotVersion'), label);
      assert.ok(await evaluate(`caches.keys().then(keys => keys.some(key => key.endsWith(${JSON.stringify(id)})))`));
      await startServer();
    };
    const editInSecondWindow = async () => {
      const current = targetId;
      const other = (await browser.send("Target.createTarget", { url: "about:blank" })).targetId;
      await attach(other);
      await page.send("Page.navigate", { url: manifestId });
      await see("Today overview");
      await click("Edit dashboard");
      await click("Resize Goals");
      await click("Save layout");
      await see("Today overview");
      await browser.send("Target.closeTarget", { targetId: other });
      await attach(current);
    };
    const pilot = { click, see, evaluate, poll, fill, key, inventory, selector, viewport, screenshot, selectBackup,
      selectDownloadDirectory, waitForBackupDownload,
      backupDir, applyUpdate, editInSecondWindow, reload: () => page.send("Page.reload"), insertText: text => page.send("Input.insertText", { text }),
      changeNetwork: offline => page.send("Network.emulateNetworkConditions",
        { offline, latency: 0, downloadThroughput: offline ? 0 : -1, uploadThroughput: offline ? 0 : -1 }),
      verifyWallpaper: async () => {
        if (appearance) { await verifyWallpaperLayer(); assert.deepEqual(await savedAppearance(), appearance); }
      },
    };
    if (process.argv.includes("--nexus")) await runNexusPilot(pilot);
    if (horizon) await runHorizonPilot({ ...pilot, live: false, recoveryCycles, retainedHorizonFixture, recoveryOnly });
    if (prime) {
      await click("Cancel session");
      await see("Session cancelled.");
      await click("Leave Focus Mode");
      await click("Edit dashboard");
      await click("Save layout");
      await click("Open ATLAS");
      await see("50 min reserved");
      await click("Dashboard");
      const beforeUpdate = await inventory(original.active);
      await applyUpdate();
      await pilot.verifyWallpaper();
      assert.deepEqual(await inventory(original.active), beforeUpdate);
      await click("Open ATLAS");
      await see("50 min reserved");
      console.log("PASS Prime protected restore, workspace switch, compatible update, wallpaper and ATLAS widget navigation");
    }
  }
  assert.deepEqual(outside, []);
  assert.deepEqual(exceptions, []);
  assert.deepEqual(contentPolicyViolations, []);
  console.log(JSON.stringify({ browser: version.Browser, os: release(), origin: manifestId, nativeInstalled: !!nativeInstalled,
    reloadMs, coldStartMs, resources, usageBytes: storage.usage, wallpaperBytes: appearance?.photoBytes, xp,
    mainTargetExternalRequests: outside.length, exceptions: exceptions.length }));
  console.log("PASS account-free start, canonical page navigation, persistence on reload, and zero external requests");
  }
} catch (error) {
  console.error(error);
  throw error;
} finally {
  try {
    if (nativeInstalled && page) await installedAppCommand("uninstall", { manifestId });
  } finally {
    await stopChrome();
    await stopServer();
  }
  const resolvedProfile = await realpath(profile);
  assert.equal(resolvedProfile, profile);
  assert.equal(dirname(resolvedProfile), tempRoot);
  assert.match(basename(resolvedProfile), /^lifeos-personal-pilot-[a-z0-9]+$/i);
  await rm(resolvedProfile, { recursive: true, force: true, maxRetries: 15, retryDelay: 250 });
}
