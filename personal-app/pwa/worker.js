/* RELEASE is generated from the final Personal build outputs. */
const origin = self.location.origin;
const app = new URL(RELEASE.scope, origin);
const namespace = "lifeos-personal-shell:";
const cacheName = namespace + RELEASE.schema + ":" + RELEASE.id;
const shellCache = /^lifeos-personal-shell:(\d+):[a-f0-9]{64}$/;
const resources = Object.entries(RELEASE.files).map(([path, hash]) => ({
  url: new URL(path, app).href,
  hash,
}));
const allowed = new Map(resources.map(resource => [resource.url, resource]));
const shell = new URL("index.html", app).href;
const releaseChannel = RELEASE.channel ?? "local";
const channelMarker = new URL(".lifeos-channel", app).href;

async function complete(cache) {
  for (const { url } of resources) if (!(await cache.match(url))) return false;
  return true;
}

async function download({ url, hash }) {
  const response = await fetch(url, { cache: "reload", credentials: "omit", redirect: "error" });
  if (!response.ok || response.url !== url) throw Error("A required LifeOS file is unavailable.");
  const bytes = await response.clone().arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const actual = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  if (actual !== hash) throw Error("A required LifeOS file differs from its build.");
  return response;
}

async function requireCompatibleSchema() {
  // Only same-schema shell updates are supported. Enumerating storage is
  // read-only and will never accidentally create or upgrade a database.
  if (typeof indexedDB.databases !== "function") throw Error("Cannot verify local storage compatibility.");
  const databases = await indexedDB.databases();
  for (const { name, version } of databases) {
    if ((name === "lifeos-personal-selection-v1" && version !== 1) ||
        (name === "lifeos-personal-appearance-v1" && version !== 1) ||
        (name?.startsWith("lifeos-universal-local-") && version !== RELEASE.schema)) {
      throw Error("LifeOS updates require a compatible workspace schema.");
    }
  }
  for (const name of await caches.keys()) {
    const prior = shellCache.exec(name);
    if (prior && Number(prior[1]) !== RELEASE.schema) throw Error("LifeOS updates require a compatible shell.");
    if (prior && name !== cacheName) {
      const marker = await (await caches.open(name)).match(channelMarker);
      if ((marker ? await marker.text() : "local") !== releaseChannel) throw Error("LifeOS channels must use separate origins.");
    }
  }
}

async function install() {
  if (self.registration.scope !== app.href) throw Error("Personal scope mismatch.");
  await requireCompatibleSchema();
  const cache = await caches.open(cacheName);
  try {
    for (const resource of resources) await cache.put(resource.url, await download(resource));
    if (!(await complete(cache))) throw Error("LifeOS is missing an offline file.");
    await requireCompatibleSchema();
    if (releaseChannel !== "local") await cache.put(channelMarker, new Response(releaseChannel));
  } catch (error) {
    await caches.delete(cacheName);
    throw error;
  }
}

self.addEventListener("install", event => event.waitUntil(install()));

// Natural activation waits for the prior worker's clients to close. Keep one
// older shell for diagnosis, and leave all other cache namespaces alone.
self.addEventListener("activate", event => event.waitUntil((async () => {
  const older = (await caches.keys()).filter(name => name !== cacheName && shellCache.test(name));
  for (const name of older.slice(0, -1)) await caches.delete(name);
})().catch(() => undefined)));

async function getResource(request, navigation) {
  const cache = await caches.open(cacheName);
  if (navigation && !(await complete(cache))) {
    try {
      for (const resource of resources) {
        if (!(await cache.match(resource.url))) await cache.put(resource.url, await download(resource));
      }
    } catch {
      return new Response(
        "<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><title>LifeOS Personal</title><main><h1>LifeOS needs its app files</h1><p>Start your LifeOS launcher or reconnect to your installation address, then reopen LifeOS. Your workspace is kept separately. Keep its site data.</p></main>",
        { status: 503, headers: { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": "default-src 'none'" } },
      );
    }
  }
  const url = navigation ? shell : request.url;
  try {
    const saved = await cache.match(url);
    if (saved) return saved;
    const response = await download(allowed.get(url));
    await cache.put(url, response.clone());
    return response;
  } catch {
    return Response.error();
  }
}

self.addEventListener("fetch", event => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  const navigation = request.mode === "navigate" && url.origin === origin &&
    (url.pathname === app.pathname || url.pathname === new URL("index.html", app).pathname);
  if (navigation || allowed.has(request.url)) event.respondWith(getResource(request, navigation));
});

self.addEventListener("message", event => {
  const port = event.ports[0];
  if (event.data !== "lifeos-shell-status" || !port || !event.source ||
      typeof event.source.url !== "string" || !event.source.url.startsWith(app.href)) return;
  event.waitUntil((async () => {
    const ready = (await caches.has(cacheName)) && await complete(await caches.open(cacheName));
    port.postMessage({ ready, id: RELEASE.id, version: RELEASE.version, channel: releaseChannel,
      schema: RELEASE.schema, notes: RELEASE.notes ?? [] });
  })().catch(() => port.postMessage({ ready: false })));
});
