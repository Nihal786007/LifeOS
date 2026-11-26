import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { containsBundleExposure } from "./ci/security-check.mjs";

const dist = process.argv.find(arg => arg.startsWith("--build="))?.slice(8) ?? "dist-personal";
const buffer = name => readFile(join(dist, name));
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const release = JSON.parse(await buffer("personal-release.json"));
const { id, scope, schema, version, channel, notes, connectors, files } = release;
assert.equal(scope, "/personal/");
assert.ok(Number.isSafeInteger(schema) && schema > 0);
assert.match(id, /^[a-f0-9]{64}$/);
assert.deepEqual((await readdir(dist)).sort(),
  ["assets", "connector-frame.html", "icon-192.png", "icon-512.png", "icon-maskable.png", "index.html", "manifest.webmanifest", "personal-release.json", "service-worker.js"]);
const assets = (await readdir(join(dist, "assets"))).map(name => "assets/" + name);
assert.deepEqual(Object.keys(files).sort(), [
  "connector-frame.html", "icon-192.png", "icon-512.png", "icon-maskable.png", "index.html", "manifest.webmanifest", ...assets,
].sort());
const worker = await buffer("service-worker.js");
const template = worker.toString().slice(worker.indexOf(10) + 1);
assert.equal(worker.toString().split("\n")[0], "const RELEASE = " + JSON.stringify(release) + ";");
assert.equal(id, hash(JSON.stringify(Object.fromEntries(Object.entries(release).filter(([key]) => key !== "id"))) + template));
if (channel !== undefined) {
  assert.ok(["local", "stable", "preview"].includes(channel));
  assert.match(version, /^\d+\.\d+\.\d+(?:-rc\.[1-9]\d*)?$/);
  assert.equal(connectors, channel === "local");
  if (release.audio !== undefined || /-rc\./.test(version)) assert.equal(release.audio, channel === "local");
  assert.ok(Array.isArray(notes) && notes.length > 0 && notes.every(note => typeof note === "string" && note.length > 0 && note.length <= 300));
}
assert.doesNotMatch(template, /\b(?:skipWaiting|clients\.claim|deleteDatabase)\s*\(/);
assert.equal(containsBundleExposure(worker.toString()), false);

const manifest = JSON.parse(await buffer("manifest.webmanifest"));
assert.deepEqual([manifest.id, manifest.start_url, manifest.scope, manifest.display], [scope, scope, scope, "standalone"]);
assert.deepEqual(manifest.icons.map(icon => [icon.src, icon.sizes, icon.purpose]), [
  ["icon-192.png", "192x192", "any"], ["icon-512.png", "512x512", "any"], ["icon-maskable.png", "512x512", "maskable"],
]);
for (const icon of manifest.icons) {
  const bytes = await buffer(icon.src);
  assert.equal(bytes.subarray(1, 4).toString(), "PNG");
  assert.equal(bytes.readUInt32BE(16) + "x" + bytes.readUInt32BE(20), icon.sizes);
}

let cachedBytes = 0;
const allBuffers = new Map();
for (const [name, digest] of Object.entries(files)) {
  assert.match(name, /^(?:assets\/[a-zA-Z0-9_.-]+|(?:index|connector-frame)\.html|manifest\.webmanifest|icon-(192|512|maskable)\.png)$/);
  const result = await buffer(name);
  assert.equal(hash(result), digest, name + " matches its release checksum");
  if (!name.endsWith(".png")) assert.equal(containsBundleExposure(result.toString()), false, name + " contains a restricted marker");
  allBuffers.set(name, result);
  cachedBytes += result.length;
}

const html = allBuffers.get("index.html").toString();
assert.match(html, /connect-src 'none'/);
assert.match(html, /worker-src 'self'/);
const frame = allBuffers.get("connector-frame.html").toString();
const frameScript = frame.match(/<script>([\s\S]*)<\/script>$/)?.[1];
assert.equal(typeof frameScript, "string");
assert.ok(frame.includes("script-src 'sha256-" + createHash("sha256").update(frameScript).digest("base64") + "';"));
if (connectors === false) {
  assert.equal(frameScript, "");
  assert.match(frame, /connect-src 'none'/);
} else assert.ok(frame.includes("connect-src https://api.open-meteo.com/v1/forecast https://www.nasa.gov/news-release/feed/ https://www.nasa.gov/feed/;"));
const initial = [...html.matchAll(/(?:href|src)="\/personal\/(assets\/[^"]+)"/g)].map(match => match[1]);
assert.ok(initial.some(name => name.endsWith(".js")));
assert.ok(initial.some(name => name.endsWith(".css")));
const entryBytes = initial.reduce((total, name) => total + allBuffers.get(name).length, 0);
const entryGzipBytes = initial.reduce((total, name) => total + gzipSync(allBuffers.get(name)).length, 0);
const initialJsGzipBytes = initial.filter(name => name.endsWith(".js"))
  .reduce((total, name) => total + gzipSync(allBuffers.get(name)).length, 0);
console.log(JSON.stringify({ id, scope, schema, version, channel, shellFiles: allBuffers.size, cachedBytes, entryBytes, entryGzipBytes, initialJsGzipBytes }));
console.log("Personal PWA release checksums, icons, runtime scope, shell and security checks passed.");
