import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { release, tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "vite";
import { containsBundleExposure } from "../ci/security-check.mjs";

const executable = process.argv[2];
if (!executable) throw Error("Pass the absolute path of an installed Chromium browser");
const result = await build({ configFile: false, publicDir: false, logLevel: "error",
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [{
    name: "synthetic-pilot-no-cloud",
    resolveId(id) {
      if (id.endsWith("/createLifeOSPowerSyncDatabase")) return "\0pilot-no-cloud";
      if (/^@(?:powersync|supabase)\//.test(id)) throw Error("Live SDK is not allowed in the pilot");
    },
    load(id) {
      if (id === "\0pilot-no-cloud") return 'export function createLifeOSPowerSyncDatabase(){throw Error("Pilot requires explicit local repositories")}';
    },
  }],
  build: { write: false, minify: false, rolldownOptions: { output: { codeSplitting: false } },
    lib: { entry: "scripts/browser/local-reliability-page.ts", formats: ["es"] } } });
const artifacts = (Array.isArray(result) ? result : [result]).flatMap(build => build.output);
const entry = artifacts.find(asset => asset.type === "chunk" && asset.isEntry);
assert.ok(entry);
const assets = new Map(artifacts.map(asset => ["/" + asset.fileName, asset]));
assert.ok(artifacts.every(asset => /^(?:assets\/)?[-a-zA-Z0-9_]+\.(?:js|css)$/.test(asset.fileName)),
  artifacts.map(asset => asset.fileName).join(", "));
assert.ok(artifacts.every(asset => !containsBundleExposure(asset.type === "chunk" ? asset.code : String(asset.source))));
const profile = await mkdtemp(join(tmpdir(), "lifeos-synthetic-browser-"));
const downloads = join(profile, "pilot-downloads");
await mkdir(downloads);
const paths = [];
const server = createServer((request, response) => {
  paths.push(request.url);
  response.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'self'; connect-src 'none'");
  const asset = assets.get(request.url);
  if (asset) {
    response.setHeader("Content-Type", asset.fileName.endsWith(".css") ? "text/css" : "text/javascript");
    response.end(asset.type === "chunk" ? asset.code : asset.source);
  } else if (request.url === "/") {
    response.setHeader("Content-Type", "text/html");
    response.end('<!doctype html><title>LifeOS local reliability pilot</title><script type="module" src="/' + entry.fileName + '"></script>');
  } else {
    response.writeHead(404).end();
  }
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

const tabs = [];
let browser;
try {
  const port = await poll(async () => Number((await readFile(join(profile, "DevToolsActivePort"), "utf8")).split(/\r?\n/)[0]));
  const endpoint = "http://127.0.0.1:" + port;
  const get = async path => (await fetch(endpoint + path)).json();
  const version = await get("/json/version");
  browser = await connect(version.webSocketDebuggerUrl);
  await browser.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloads });
  console.log(JSON.stringify({ browser: version.Browser, os: process.platform + " " + release(), origin, profile: "new temporary Chromium profile" }));

  async function tab() {
    const { targetId } = await browser.send("Target.createTarget", { url: "about:blank" });
    const target = await poll(async () => {
      const row = (await get("/json/list")).find(candidate => candidate.id === targetId);
      assert.ok(row);
      return row;
    });
    const errors = [];
    const client = await connect(target.webSocketDebuggerUrl, message => {
      if (message.method === "Runtime.exceptionThrown") {
        const details = message.params.exceptionDetails;
        errors.push(details.exception?.description ?? details.text);
      }
    });
    tabs.push(client);
    await client.send("Runtime.enable");
    const navigation = await client.send("Page.navigate", { url: origin });
    if (navigation.errorText) throw Error(navigation.errorText);
    async function evaluate(expression) {
      const response = await client.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
      if (response.exceptionDetails) throw Error(response.exceptionDetails.exception?.description ?? response.exceptionDetails.text);
      return response.result.value;
    }
    await poll(async () => assert.equal(await evaluate("typeof pilot"), "object", errors.join("\n") || String(paths)));
    return { evaluate, async file(path) {
      const { root } = await client.send("DOM.getDocument");
      const { nodeId } = await client.send("DOM.querySelector", { nodeId: root.nodeId, selector: "#backup-file" });
      assert.ok(nodeId);
      await client.send("DOM.setFileInputFiles", { files: [path], nodeId });
    }, async freeze(state) {
      await client.send("Page.setWebLifecycleState", { state });
    }, async offline() {
      await client.send("Network.enable");
      await client.send("Network.emulateNetworkConditions", {
        offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0,
      });
      assert.equal(await evaluate("navigator.onLine"), false);
    }, async reload() {
      const before = await evaluate("performance.timeOrigin");
      await client.send("Page.reload", { ignoreCache: true });
      await poll(async () => {
        assert.notEqual(await evaluate("performance.timeOrigin"), before);
        assert.equal(await evaluate("typeof pilot"), "object");
      });
    }, async close() { client.close(); await browser.send("Target.closeTarget", { targetId }); } };
  }

  const primary = await tab();
  assert.deepEqual(await primary.evaluate("pilot.upgrade()"), { blocked: "blocked", version: 4, title: "Synthetic original task" });
  console.log("PASS native v3 creation, blocked v4 upgrade, retry and retained Task");
  const other = await tab();
  const [initialA, initialB] = await Promise.all([primary.evaluate("pilot.selectTask()"), other.evaluate("pilot.selectTask()")]);
  assert.equal(initialA, initialB);
  assert.equal(await primary.evaluate("pilot.replaceTask('Synthetic winning task')"), "saved");
  assert.equal(await other.evaluate("pilot.replaceTask('Synthetic stale task')"), "revision-conflict");
  await other.close();
  const reopened = await tab();
  assert.equal(await reopened.evaluate("pilot.selectTask()"), "Synthetic winning task");
  console.log("PASS concurrent tabs reject stale write; closure and reopening retain winner");

  assert.equal(await primary.evaluate("pilot.focusStart()"), "running");
  assert.equal(await reopened.evaluate("pilot.focusAbort()"), "aborted");
  assert.deepEqual(await primary.evaluate("pilot.focusRecover()"), { active: "running", receipts: 0 });
  assert.equal((await primary.evaluate("pilot.state()")).types.length, 0);
  assert.equal((await primary.evaluate("pilot.focusFinish()")).status, "unknown");
  await primary.close();
  await reopened.reload();
  assert.deepEqual(await reopened.evaluate("pilot.focusRecover()"), { active: null, receipts: 1, duration: 60_000 });
  assert.deepEqual((await reopened.evaluate("pilot.state()")).types, ["focus_session_completed"]);
  console.log("PASS request-success abort, lost Focus acknowledgement, navigation and read-only receipt recovery");

  await reopened.evaluate("pilot.seedHabit()");
  const competitor = await tab();
  await Promise.all([reopened.offline(), competitor.offline()]);
  const habitResults = await Promise.all([reopened.evaluate("pilot.habit()"), competitor.evaluate("pilot.habit()")]);
  assert.equal(habitResults.filter(status => status === "saved").length, 1);
  assert.ok(habitResults.includes("unchanged") || habitResults.includes("revision-conflict"));
  const taskResults = await Promise.all([reopened.evaluate("pilot.task()"), competitor.evaluate("pilot.task()")]);
  assert.deepEqual(taskResults.sort(), ["recovered", "saved"]);
  const state = await competitor.evaluate("pilot.state()");
  assert.equal(state.completions, 1);
  assert.equal(state.task.completed, true);
  assert.equal(state.types.filter(type => type === "task_completed").length, 1);
  assert.equal(state.types.filter(type => type === "habit_completed").length, 1);
  assert.ok(state.xp > 0);
  assert.deepEqual(await competitor.evaluate("pilot.isolation()"), { tasks: 0, history: 0, receipts: 0 });
  console.log("PASS offline competing Task/Habit commands, single History event per completion, History-derived XP and workspace isolation");

  assert.deepEqual(await competitor.evaluate("pilot.parent()"), {
    first: "saved", repeat: "recovered", linked: true, standalone: false, events: 1,
  });
  console.log("PASS offline explicit Goal execution, preserved standalone Task and exact duplicate receipt");

  const focus = await tab();
  await focus.offline();
  await focus.evaluate("pilot.mountFocus()");
  const button = label => '[...document.querySelectorAll("button")].find(button => button.textContent.trim() === ' + JSON.stringify(label) + ')';
  const click = async label => {
    await poll(async () => assert.equal(await focus.evaluate('Boolean(' + button(label) + ' && !' + button(label) + '.disabled)'), true));
    await focus.evaluate(button(label) + '.click()');
  };
  await poll(async () => assert.equal(await focus.evaluate("Boolean(document.querySelector('#focus-task option[value=\"9\"]'))"), true));
  await focus.evaluate("const taskSelect = document.querySelector('#focus-task'); taskSelect.value = '9'; taskSelect.dispatchEvent(new Event('change', { bubbles: true }))");
  await click("Start Focus");
  await poll(async () => assert.equal(await focus.evaluate("Boolean(" + button("Pause") + ")"), true));
  await focus.freeze("frozen");
  await delay(2_100);
  await focus.freeze("active");
  await delay(1_200);
  await click("End Session");
  await poll(async () => assert.equal(await focus.evaluate("document.querySelector('dialog').textContent.includes('could not be measured')"), true));
  await focus.evaluate("const duration = document.querySelector('#local-focus-duration'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(duration, '1'); duration.dispatchEvent(new Event('input', { bubbles: true }))");
  await click("Save confirmed duration");
  await poll(async () => assert.equal(await focus.evaluate("document.body.textContent.includes('Focus session saved.')"), true));
  console.log("PASS real offline Focus controls, Chromium freeze/resume warning and explicit duration confirmation");

  const source = await focus.evaluate("pilot.inspectArchive()");
  await focus.evaluate("document.querySelector('#backup-download').click()");
  const downloaded = join(downloads, "lifeos-synthetic.json");
  const file = await poll(async () => JSON.parse(await readFile(downloaded, "utf8")));
  assert.deepEqual(file.data, source);
  const invalidPath = join(downloads, "invalid-synthetic.json");
  await writeFile(invalidPath, JSON.stringify({ ...file, digest: "0".repeat(64) }));
  await focus.file(invalidPath);
  await poll(async () => assert.equal(await focus.evaluate("pilot.restoreResult()"), "rejected"));
  await focus.file(downloaded);
  const restored = await poll(async () => {
    const value = await focus.evaluate("pilot.restoreResult()");
    assert.equal(value?.identity?.kind, "local");
    return value;
  });
  assert.notEqual(restored.identity.workspaceId, file.workspaceId);
  assert.equal(restored.inventory["parent-execution-receipts"], 0);
  await focus.close();
  const afterRestore = await tab();
  const candidate = await afterRestore.evaluate("pilot.inspectCandidate(" + JSON.stringify(restored.identity.workspaceId) + ")");
  const originalXP = file.data["execution-history"].reduce((sum, row) => sum + row.value.record.xpAwarded, 0);
  assert.deepEqual(candidate, { taskIds: [4, 7, 9], completedGoals: 1, focusCount: 2, xp: originalXP,
    completions: 1, sourceReceiptTrust: 0 });
  assert.deepEqual(await afterRestore.evaluate("pilot.inspectArchive()"), source);
  console.log("PASS native download, invalid file rejection, restored candidate reopening and exact source preservation");
  assert.ok(paths.every(path => path === "/" || path === "/favicon.ico" || assets.has(path)));
  console.log("PASS loopback-only harness with CSP connect-src none");
} finally {
  for (const client of tabs) client.close();
  if (browser) {
    // Browser.close can end the transport before replying.
    await Promise.race([browser.send("Browser.close").catch(() => undefined), delay(1000)]);
    browser.close();
  }
  chrome.kill();
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}
