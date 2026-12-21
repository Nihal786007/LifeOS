import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { promisify } from "node:util";
import { createServer } from "vite";

const chrome = process.argv[2] ?? "google-chrome";
const temp = await realpath(tmpdir());
const profile = await mkdtemp(join(temp, "lifeos-ci-chrome-"));
const server = await createServer({
  server: { host: "127.0.0.1", port: 0, hmr: false },
  logLevel: "error",
  envFile: false,
});

try {
  await server.listen();
  const address = server.httpServer.address();
  assert.equal(address.address, "127.0.0.1");
  const url = `http://127.0.0.1:${address.port}/tests/browser/stabilization.html`;
  const { stdout } = await promisify(execFile)(chrome, [
    "--headless", `--user-data-dir=${profile}`,
    "--no-first-run", "--no-default-browser-check", "--disable-background-networking",
    "--disable-component-update", "--disable-sync", "--no-proxy-server",
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
    "--dump-dom", "--timeout=20000", "--virtual-time-budget=10000", url,
  ], { timeout: 40_000, maxBuffer: 1024 * 1024 });
  const result = /<output id="result">([^<]*)<\/output>/.exec(stdout)?.[1];
  assert.equal(result, "PASS 3 mounted regressions", result ?? "Browser test page did not load");
  console.log(result);
} finally {
  await server.close();
  const resolved = await realpath(profile);
  assert.equal(dirname(resolved), temp);
  assert.match(basename(resolved), /^lifeos-ci-chrome-[a-z0-9]+$/i);
  await rm(resolved, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
