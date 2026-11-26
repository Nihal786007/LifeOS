import { strict as assert } from "node:assert";
import { createHash, webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../../personal-app/pwa/worker.js", import.meta.url), "utf8");
const origin = "http://127.0.0.1:5296";
const scope = origin + "/personal/";
const shellFiles = { "index.html": "synthetic html", "assets/app.js": "synthetic app", "assets/page.js": "synthetic lazy route" };
const generation = "a".repeat(64);
const name = "lifeos-personal-shell:4:" + generation;

interface WorkerEvent {
  waitUntil?: (work: Promise<unknown>) => void;
  respondWith?: (response: Promise<Response>) => void;
  request?: { url: string; method: string; mode: string };
  data?: string;
  ports?: { postMessage(message: { ready: boolean }): void }[];
  source?: { url: string };
}

function fixture(options: { scope?: string; schema?: number; channel?: string; databases?: { name: string; version: number }[]; fail?: string; tamper?: string } = {}) {
  const stores = new Map<string, Map<string, Response>>();
  const handlers = new Map<string, (event: WorkerEvent) => void>();
  const requested: string[] = [];
  const release = { scope: "/personal/", schema: options.schema ?? 4, channel: options.channel, id: generation,
    files: Object.fromEntries(Object.entries(shellFiles).map(([path, value]) => [path, createHash("sha256").update(value).digest("hex")])) };
  runInNewContext(source, {
    RELEASE: release, URL, Response, crypto: webcrypto,
    indexedDB: { databases: async () => options.databases ?? [] },
    self: { location: { origin }, registration: { scope: options.scope ?? scope },
      addEventListener: (type: string, listener: (event: WorkerEvent) => void) => handlers.set(type, listener) },
    caches: {
      keys: async () => [...stores.keys()],
      has: async (key: string) => stores.has(key),
      delete: async (key: string) => stores.delete(key),
      open: async (key: string) => {
        if (!stores.has(key)) stores.set(key, new Map());
        const store = stores.get(key)!;
        return { put: async (url: string, value: Response) => store.set(url, value.clone()),
          match: async (url: string) => store.get(url)?.clone() };
      },
    },
    fetch: async (url: string) => {
      requested.push(url);
      const path = url.slice(scope.length) as keyof typeof shellFiles;
      if (options.fail === path) throw Error("synthetic connection lost");
      const response = new Response(options.tamper === path ? "wrong release" : shellFiles[path]);
      Object.defineProperty(response, "url", { value: url });
      return response;
    },
  });
  function signal(type: string, extra: WorkerEvent = {}) {
    let reply: Promise<unknown> | undefined;
    handlers.get(type)?.({ waitUntil: value => { reply = value; }, ...extra });
    return reply;
  }
  return {
    stores, requested,
    install: () => signal("install")!,
    activate: () => signal("activate")!,
    request(path: string, mode = "cors", method = "GET") {
      let response: Promise<Response> | undefined;
      signal("fetch", { request: { url: new URL(path, scope).href, mode, method }, respondWith: value => { response = value; } });
      return response;
    },
    async ready(url = scope) {
      let ready: boolean | undefined;
      await signal("message", { data: "lifeos-shell-status", source: { url }, ports: [{ postMessage: message => { ready = message.ready; } }] });
      return ready;
    },
  };
}

test("Personal shell is ready only after pre-caching all digest-verified files", async () => {
  const worker = fixture();
  assert.equal(await worker.ready(), false);
  await worker.install();
  assert.deepEqual([...worker.stores.get(name)!.keys()], Object.keys(shellFiles).map(path => scope + path));
  assert.equal(await worker.ready(), true);
  assert.equal(await worker.ready(origin + "/"), undefined);
});

test("Personal shell and lazy route resources load from one cache with no request to the server", async () => {
  const worker = fixture();
  await worker.install();
  worker.requested.length = 0;
  assert.equal(await (await worker.request("./", "navigate"))!.text(), shellFiles["index.html"]);
  assert.equal(await (await worker.request("assets/page.js"))!.text(), shellFiles["assets/page.js"]);
  assert.deepEqual(worker.requested, []);
});

test("Personal worker only handles exact shell URLs and its specific navigations", async () => {
  const worker = fixture();
  assert.equal(worker.request("/", "navigate"), undefined);
  assert.equal(worker.request("/demo/", "navigate"), undefined);
  assert.equal(worker.request("other", "navigate"), undefined);
  assert.equal(worker.request("assets/app.js", "cors", "POST"), undefined);
  assert.equal(worker.request("assets/app.js?v=other"), undefined);
  assert.equal(worker.request("https://example.invalid/personal/assets/app.js"), undefined);
});

test("interrupted update leaves the previously installed shell and unrelated caches intact", async () => {
  const worker = fixture({ fail: "assets/page.js" });
  const previous = "lifeos-personal-shell:4:" + "b".repeat(64);
  worker.stores.set(previous, new Map());
  worker.stores.set("unrelated", new Map());
  await assert.rejects(worker.install(), /connection lost/);
  assert.deepEqual([...worker.stores.keys()], [previous, "unrelated"]);
});

test("public updates reject both unmarked local shells and a different public channel", async () => {
  const worker = fixture({ channel: "preview" });
  const stable = "lifeos-personal-shell:4:" + "b".repeat(64);
  const old = new Map<string, Response>();
  worker.stores.set(stable, old);
  await assert.rejects(worker.install(), /separate origins/);
  old.set(scope + ".lifeos-channel", new Response("stable"));
  await assert.rejects(worker.install(), /separate origins/);
  assert.deepEqual([...worker.stores.keys()], [stable]);
  assert.deepEqual(worker.requested, []);
});

test("same-channel updates prepare a verified shell and retain the previous cache", async () => {
  const worker = fixture({ channel: "stable" });
  const previous = "lifeos-personal-shell:4:" + "b".repeat(64);
  worker.stores.set(previous, new Map([[scope + ".lifeos-channel", new Response("stable")]]));
  await worker.install();
  assert.equal(await worker.stores.get(name)?.get(scope + ".lifeos-channel")?.text(), "stable");
  assert.equal(worker.stores.has(previous), true);
  assert.equal(await worker.ready(), true);
});

test("a mixed-version asset rejects the whole new Personal installation", async () => {
  const worker = fixture({ tamper: "assets/app.js" });
  await assert.rejects(worker.install(), /differs from its build/);
  assert.equal(worker.stores.has(name), false);
  assert.equal(await worker.ready(), false);
});

test("a missing offline file offers recovery guidance and does not clear the existing shell", async () => {
  const network: { fail?: string } = {};
  const worker = fixture(network);
  await worker.install();
  worker.stores.get(name)!.delete(scope + "assets/page.js");
  network.fail = "assets/page.js";
  assert.equal(await worker.ready(), false);
  const offline = await worker.request("./", "navigate");
  assert.equal(offline?.status, 503);
  assert.match(await offline!.text(), /Keep its site data/);
  assert.equal(worker.stores.get(name)!.size, 2);
  delete network.fail;
  const reopened = await worker.request("./", "navigate");
  assert.equal(reopened?.status, 200);
  assert.equal(await worker.ready(), true);
});

test("Personal installation cannot bind a broader service-worker scope", async () => {
  const worker = fixture({ scope: origin + "/" });
  await assert.rejects(worker.install(), /scope mismatch/);
  assert.equal(worker.stores.size, 0);
});

test("Personal installation rejects database and cached-shell schema mismatches before writing caches", async () => {
  const withDatabase = fixture({ schema: 5, databases: [{ name: "lifeos-universal-local-example", version: 4 }] });
  await assert.rejects(withDatabase.install(), /compatible workspace schema/);
  assert.equal(withDatabase.stores.size, 0);
  const withShell = fixture({ schema: 5 });
  withShell.stores.set(name, new Map());
  await assert.rejects(withShell.install(), /compatible shell/);
  assert.deepEqual([...withShell.stores.keys()], [name]);
});

test("natural activation prunes only excessive prior Personal shell caches", async () => {
  const worker = fixture();
  const older = "lifeos-personal-shell:4:" + "b".repeat(64);
  const previous = "lifeos-personal-shell:4:" + "c".repeat(64);
  for (const key of [older, "unrelated", previous]) worker.stores.set(key, new Map());
  await worker.install();
  await worker.activate();
  assert.deepEqual([...worker.stores.keys()], ["unrelated", previous, name]);
});
