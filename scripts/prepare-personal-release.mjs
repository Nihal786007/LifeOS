import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const [, , channel, destination] = process.argv;
assert.ok(["stable", "preview"].includes(channel) && destination,
  "Usage: node scripts/prepare-personal-release.mjs stable|preview NEW_OUTPUT_DIRECTORY");

const repository = fileURLToPath(new URL("../", import.meta.url));
const output = resolve(destination);
// Require an unused output directory so prior release artifacts remain intact.
await mkdir(output);
const build = join(output, "dist-personal");
const site = join(output, "site");
const run = (script, args, env = process.env) => execFileSync(process.execPath,
  [join(repository, script), ...args], { cwd: repository, env, stdio: "inherit" });

run("node_modules/vite/bin/vite.js", ["build", "--config", "vite.personal.config.ts", "--outDir", build],
  { ...process.env, LIFEOS_RELEASE_CHANNEL: channel });
run("scripts/verify-personal-pwa.mjs", [`--build=${build}`]);
const release = JSON.parse(await readFile(join(build, "personal-release.json"), "utf8"));
assert.equal(release.channel, channel);
assert.equal(release.connectors, false);
assert.equal(release.audio, false);

await mkdir(site);
await cp(build, join(site, "personal"), { recursive: true, force: false, errorOnExist: true });
const revalidate = ["", "index.html", "service-worker.js", "personal-release.json", "manifest.webmanifest"]
  .map(file => `/personal/${file}\n  Cache-Control: no-cache`).join("\n");
await writeFile(join(site, "_headers"), `/personal/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
${revalidate}
`);
const files = {};
const paths = await readdir(site, { recursive: true, withFileTypes: true });
for (const file of paths.filter(file => file.isFile())
  .map(file => join(file.parentPath, file.name).slice(site.length + 1).replaceAll("\\", "/")).sort()) {
  files[file] = createHash("sha256").update(await readFile(join(site, file))).digest("hex");
}
await writeFile(join(output, "checksums.json"), JSON.stringify({ channel, release: release.id, files }, null, 2) + "\n");
console.log(`Prepared ${channel} ${release.id} locally at ${site}`);
