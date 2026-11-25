import assert from "node:assert/strict";
import test from "node:test";
import { chooseOpening, openingDuration } from "../../src/personal/appearance/opening.ts";
import { claimFirstOpening, readOrSaveAppearance } from "../../src/personal/appearance/appearanceStorage.ts";
import { normalizeAppearance, openingChoices } from "../../src/personal/appearance/appearancePreferences.ts";
import { indexedFixture } from "./localIndexedDBFixtures.ts";

test("Signature automatic startup uses a full opening first and a shorter repeat", () => {
  assert.equal(chooseOpening("automatic", true, false), "full");
  assert.equal(chooseOpening("automatic", false, false), "short");
  assert.ok(openingDuration.full >= 3000 && openingDuration.full <= 5000);
  assert.ok(openingDuration.short < openingDuration.full);
});

test("Signature explicit opening choices override launch history", () => {
  for (const first of [true, false]) {
    assert.equal(chooseOpening("full", first, false), "full");
    assert.equal(chooseOpening("short", first, false), "short");
    assert.equal(chooseOpening("off", first, false), null);
  }
});

test("Signature reduced motion suppresses every autoplay choice", () => {
  for (const choice of openingChoices) assert.equal(chooseOpening(choice, true, true), null);
});

test("Signature replay is explicit even from Off and becomes a still under reduced motion", () => {
  assert.equal(chooseOpening("off", false, false, true), "full");
  assert.equal(chooseOpening("off", false, true, true), "still");
});

test("Signature appearance preserves existing settings and normalizes missing or invalid opening values", () => {
  const previous = normalizeAppearance({ accent: "jade", sidebarOpacity: 82 });
  assert.equal(previous.opening, "automatic");
  assert.equal(previous.accent, "jade");
  assert.equal(previous.sidebarOpacity, 82);
  assert.equal(normalizeAppearance({ opening: "unknown" }).opening, "automatic");
  for (const choice of openingChoices) assert.equal(normalizeAppearance({ opening: choice }).opening, choice);
});

test("Signature first-opening metadata is atomic across connections and does not change the appearance revision", async t => {
  const { factory } = indexedFixture(t);
  const initial = await readOrSaveAppearance(factory);
  const saved = await readOrSaveAppearance(factory, { ...initial, settings: { ...initial.settings, opening: "off", accent: "jade" } });
  const claims = await Promise.all([claimFirstOpening(factory), claimFirstOpening(factory), claimFirstOpening(factory)]);
  assert.equal(claims.filter(Boolean).length, 1);
  assert.equal(await claimFirstOpening(factory), false);
  assert.deepEqual(await readOrSaveAppearance(factory), saved);
});
