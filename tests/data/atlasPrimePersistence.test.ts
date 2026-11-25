import assert from "node:assert/strict";
import test from "node:test";
import { PRIME_DATASET, PRIME_ID } from "../../src/atlas/prime/planningInputs.ts";
import { localAtlasPlanningRepository } from "../../src/data/local/localAtlasPlanningRepository.ts";
import { exportWorkspaceArchive, parseWorkspaceArchive } from "../../src/data/recovery/workspaceArchive.ts";
import { restoreWorkspaceCandidate } from "../../src/data/recovery/restoreWorkspaceCandidate.ts";
import { workspaceKey } from "../../src/workspace/workspaceIdentity.ts";
import { day, estimate, planning } from "../atlas/atlasPrimeFixtures.ts";
import { executionFixture } from "./localExecutionFixtures.ts";
import { localB } from "./localIndexedDBFixtures.ts";

test("planning writes are local, revision-fenced and independent of Tasks, XP and History", async t => {
  const f = executionFixture(t), source = f.make(), peer = f.make(), scope = f.authority();
  await f.seed(source);
  const previous = await parseWorkspaceArchive(await exportWorkspaceArchive(source.database, scope));
  const a = localAtlasPlanningRepository(source.database, scope), b = localAtlasPlanningRepository(peer.database, scope);
  const choices = await Promise.allSettled([a.save(0, planning()), b.save(0, planning({ bufferMinutes: 15 }))]);
  assert.equal(choices.filter(item => item.status === "fulfilled").length, 1);
  const next = await parseWorkspaceArchive(await exportWorkspaceArchive(source.database, scope));
  const { [PRIME_DATASET]: saved, ...canonical } = next.data;
  assert.deepEqual(canonical, previous.data);
  assert.equal(saved?.length, 1);
  assert.equal((await b.read()).revision, 1);
});

test("untrusted owner and retired workspace cannot read, write or overwrite planning inputs", async t => {
  const f = executionFixture(t), ws = f.make(), other = f.make(localB);
  const ownerA = f.authority(), ownerB = f.authority(localB);
  const a = localAtlasPlanningRepository(ws.database, ownerA), b = localAtlasPlanningRepository(other.database, ownerB);
  const saved = await a.save(0, planning({ effort: [estimate(1, 40)] }));
  assert.equal((await b.read()).revision, 0);
  await assert.rejects(localAtlasPlanningRepository(other.database, ownerA).save(0, planning()));
  const retired = localAtlasPlanningRepository(ws.database, { key: ownerA.key, assertCurrent() { throw Error("retired"); } });
  await assert.rejects(retired.read());
  await assert.rejects(retired.save(1, planning()));
  assert.deepEqual(await a.read(), saved);
  assert.equal((await b.read()).revision, 0);
});

test("malformed planning fields and unknown record versions fail closed", async t => {
  const f = executionFixture(t), ws = f.make(), scope = f.authority();
  const repo = localAtlasPlanningRepository(ws.database, scope);
  await assert.rejects(repo.save(0, planning({ day: day({ minutes: 1441 }) })));
  await assert.rejects(repo.save(0, planning({ effort: [estimate(1, 25), estimate(1, 30)] })));
  await ws.database.transaction("readwrite", tx => tx.put(PRIME_DATASET, PRIME_ID, { version: 2, owner: scope.key, revision: 1, inputs: planning() }));
  await assert.rejects(repo.read());
  await assert.rejects(exportWorkspaceArchive(ws.database, scope));
});

test("protected archive payload carries planning inputs, remapping owner and resetting revision on candidate restore", async t => {
  const f = executionFixture(t), ws = f.make(), scope = f.authority();
  const repo = localAtlasPlanningRepository(ws.database, scope);
  const inputs = planning({ effort: [estimate(1, 75, { minimum: 55, split: true })], breakMinutes: 5 });
  await repo.save(0, planning());
  await repo.save(1, inputs);
  const archive = await exportWorkspaceArchive(ws.database, scope);
  const candidate = await restoreWorkspaceCandidate(archive, scope, { factory: f.f.factory, channelFactory: null });
  const copy = f.make(candidate.identity), authority = f.authority(candidate.identity);
  const row = await localAtlasPlanningRepository(copy.database, authority).read();
  assert.equal(row.owner, workspaceKey(candidate.identity));
  assert.notEqual(row.owner, scope.key);
  assert.equal(row.revision, 1);
  assert.deepEqual(row.inputs, inputs);
  assert.equal((await repo.read()).revision, 2);
});

test("existing format-1 backups and current-schema workspaces need no migration or fabricated inputs", async t => {
  const f = executionFixture(t), source = f.make(), scope = f.authority();
  const raw = await exportWorkspaceArchive(source.database, scope);
  assert.ok(!Object.hasOwn((await parseWorkspaceArchive(raw)).data, PRIME_DATASET));
  const candidate = await restoreWorkspaceCandidate(raw, scope, { factory: f.f.factory, channelFactory: null });
  const reopened = f.make(candidate.identity);
  const empty = await localAtlasPlanningRepository(reopened.database, f.authority(candidate.identity)).read();
  assert.equal(empty.revision, 0);
  assert.deepEqual(empty.inputs, { day: null, effort: [], breakMinutes: 0, bufferMinutes: 0 });
});
