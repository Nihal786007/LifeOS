import test from "node:test";
import assert from "node:assert/strict";
import { executionFixture, command, stamp } from "./localExecutionFixtures.ts";
import { exportWorkspaceArchive } from "../../src/data/recovery/workspaceArchive.ts";
import { restoreWorkspaceCandidate } from "../../src/data/recovery/restoreWorkspaceCandidate.ts";
import { MAX_PROTECTED_ARCHIVE_BYTES, protectWorkspaceArchive, unlockWorkspaceArchive } from "../../src/data/recovery/protectedWorkspaceArchive.ts";
const key = "Synthetic passphrase café 🔑";

test("protected backup round-trips Unicode and restores canonical state while source stays intact", async t => {
  const f = executionFixture(t), source = f.make(), scope = f.authority();
  await f.seed(source, true);
  await source.services.captureRepository.insert({ id: 91, text: "Synthetic note • नमस्ते", createdAt: stamp });
  await source.services.taskRepository.execution!.execute(command(), scope);
  const plaintext = await exportWorkspaceArchive(source.database, scope);
  const protectedText = await protectWorkspaceArchive(plaintext, key);
  assert.ok(!protectedText.includes("Synthetic note") && !protectedText.includes("workspaceId") && !protectedText.includes(key));
  const unlocked = await unlockWorkspaceArchive(protectedText, key);
  assert.equal(unlocked, plaintext);
  const result = await restoreWorkspaceCandidate(unlocked, scope, { factory: f.f.factory, channelFactory: null });
  const candidate = f.make(result.identity);
  assert.deepEqual(await candidate.services.captureRepository.initialize(), await source.services.captureRepository.initialize());
  assert.deepEqual(await candidate.services.taskRepository.readCurrent(), await source.services.taskRepository.readCurrent());
  assert.deepEqual(await candidate.services.executionHistoryRepository.readCurrent(), await source.services.executionHistoryRepository.readCurrent());
  const after = JSON.parse(await exportWorkspaceArchive(source.database, scope));
  assert.deepEqual(after.data, JSON.parse(plaintext).data);
});

test("every protected export uses a distinct salt and nonce", async t => {
  const f = executionFixture(t), source = f.make();
  const archive = await exportWorkspaceArchive(source.database, f.authority());
  const first = JSON.parse(await protectWorkspaceArchive(archive, key));
  const second = JSON.parse(await protectWorkspaceArchive(archive, key));
  assert.notEqual(first.salt, second.salt);
  assert.notEqual(first.nonce, second.nonce);
  assert.equal(atob(first.salt).length, 16);
  assert.equal(atob(first.nonce).length, 12);
});

test("wrong password, modified nonce and damaged ciphertext are rejected without exposing content", async t => {
  const f = executionFixture(t), source = f.make();
  const protectedText = await protectWorkspaceArchive(await exportWorkspaceArchive(source.database, f.authority()), key);
  const original = JSON.parse(protectedText);
  const change = (value: string) => (value[0] === "A" ? "B" : "A") + value.slice(1);
  const rejected = /Could not unlock the backup/;
  await assert.rejects(unlockWorkspaceArchive(protectedText, "Wrong synthetic password"), rejected);
  await assert.rejects(unlockWorkspaceArchive(JSON.stringify({ ...original, nonce: change(original.nonce) }), key), rejected);
  await assert.rejects(unlockWorkspaceArchive(JSON.stringify({ ...original, ciphertext: change(original.ciphertext) }), key), rejected);
  assert.equal((await f.f.factory.databases()).length, 1);
});

test("protected backup rejects unsupported formats, plaintext and hostile KDF parameters before key derivation", async t => {
  const f = executionFixture(t), source = f.make();
  const archive = await exportWorkspaceArchive(source.database, f.authority());
  const original = JSON.parse(await protectWorkspaceArchive(archive, key));
  const derive = t.mock.method(crypto.subtle, "deriveKey", () => { throw Error("Must not derive"); });
  for (const sample of [
    { ...original, version: 2 }, { ...original, kdf: "other" }, { ...original, iterations: Number.MAX_SAFE_INTEGER },
    { ...original, salt: "AAAA" }, { ...original, nonce: "AAAA" }, { ...original, unexpected: true },
  ]) await assert.rejects(unlockWorkspaceArchive(JSON.stringify(sample), key), /unsupported or invalid/);
  await assert.rejects(unlockWorkspaceArchive(archive, key), /unsupported or invalid/);
  await assert.rejects(unlockWorkspaceArchive(" ".repeat(MAX_PROTECTED_ARCHIVE_BYTES + 1), key), /unsupported or invalid/);
  assert.equal(derive.mock.callCount(), 0);
});

test("an interruption during encryption produces no backup result or diagnostic content", async t => {
  const f = executionFixture(t), source = f.make(), controller = new AbortController();
  const archive = await exportWorkspaceArchive(source.database, f.authority());
  const original = crypto.subtle.encrypt.bind(crypto.subtle);
  t.mock.method(crypto.subtle, "encrypt", async (...args: Parameters<typeof original>) => {
    const result = await original(...args);
    controller.abort();
    return result;
  });
  const print = t.mock.method(console, "log", () => undefined);
  await assert.rejects(protectWorkspaceArchive(archive, key, controller.signal), { name: "AbortError" });
  assert.equal(print.mock.callCount(), 0);
  assert.deepEqual(await source.services.executionHistoryRepository.readCurrent(), []);
});

test("recognized credential fields fail export before a protected archive can be built", async t => {
  const f = executionFixture(t), source = f.make();
  const fixture = { id: 91, text: "Synthetic", createdAt: stamp, extras: { privateKey: "fixture" } };
  await source.services.captureRepository.insert(fixture);
  const encrypt = t.mock.method(crypto.subtle, "encrypt", () => { throw Error("Unexpected encryption"); });
  await assert.rejects(async () => protectWorkspaceArchive(await exportWorkspaceArchive(source.database, f.authority()), key));
  assert.equal(encrypt.mock.callCount(), 0);
});
