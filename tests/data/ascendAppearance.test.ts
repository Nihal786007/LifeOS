import assert from "node:assert/strict";
import test from "node:test";
import { accentContrast, defaultAppearance, hexAccent, normalizeAppearance, readableAccent } from "../../src/personal/appearance/appearancePreferences.ts";
import { exportAppearanceProfile, importAppearanceProfile, MAX_APPEARANCE_PROFILE } from "../../src/personal/appearance/appearanceProfile.ts";

test("Ascend keeps the entered accent while correcting contrast for the active palette", () => {
  for (const hex of ["#000000", "#ffffff", "#ff0000", "#ffff00", "#141414", "#0077ff", "#77ee00", "#d763a2"]) {
    const requested = normalizeAppearance({ customAccent: hex }).customAccent!;
    assert.equal(requested, hex);
    for (const palette of ["dark", "light"] as const) {
      const result = readableAccent(requested, palette);
      assert.ok(accentContrast(result.value, palette === "dark" ? "#4a5059" : "#c4c9d2") >= 4.5);
      assert.ok(accentContrast(result.value, result.foreground) >= 4.5);
    }
  }
});
test("Ascend accepts an exact six-digit HEX and clamps new local controls", () => {
  assert.equal(hexAccent("#AbC123"), "#abc123");
  assert.equal(hexAccent("#abc"), undefined);
  assert.equal(hexAccent("url(example.invalid)"), undefined);
  const normalized = normalizeAppearance({ surfaceTint: 140, buttonGlass: -4 });
  assert.equal(normalized.surfaceTint, 100);
  assert.equal(normalized.buttonGlass, 0);
});
test("Ascend appearance profiles round-trip controls and both wallpaper blobs", async () => {
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=";
  const photo = new Blob([Uint8Array.from(atob(png), code => code.charCodeAt(0))], { type: "image/png" });
  const next = defaultAppearance();
  next.customAccent = "#cc278d";
  next.buttonGlass = 64;
  next.surfaceTint = 24;
  next.light = { ...next.light, scene: "photo", x: 29, fit: "contain", photo };
  next.dark = { ...next.dark, scene: "photo", blur: 8, photo };
  const saved = importAppearanceProfile(await exportAppearanceProfile(next));
  assert.deepEqual(saved, next);
  assert.deepEqual(await saved.dark.photo?.arrayBuffer(), await photo.arrayBuffer());
  assert.deepEqual(await saved.light.photo?.arrayBuffer(), await photo.arrayBuffer());
});
test("Ascend rejects unsupported appearance data and overstated image limits", async () => {
  const raw = JSON.parse(await exportAppearanceProfile(defaultAppearance()));
  for (const settings of [
    { ...raw.settings, records: [] },
    { ...raw.settings, customAccent: "javascript:" },
    { ...raw.settings, buttonGlass: 101 },
    { ...raw.settings, dark: { ...raw.settings.dark, photo: { mime: "image/svg+xml", base64: "AA==" } } },
    { ...raw.settings, dark: { ...raw.settings.dark, scene: "photo" } },
  ]) assert.throws(() => importAppearanceProfile(JSON.stringify({ ...raw, settings })));
  assert.throws(() => importAppearanceProfile(" ".repeat(MAX_APPEARANCE_PROFILE + 1)));
});
