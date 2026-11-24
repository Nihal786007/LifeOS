import test from "node:test";
import assert from "node:assert/strict";
import { IDBObjectStore } from "fake-indexeddb";
import { indexedFixture } from "./localIndexedDBFixtures.ts";
import { APPEARANCE_DATABASE, readOrSaveAppearance } from "../../src/personal/appearance/appearanceStorage.ts";
import { accentColors, defaultAppearance, MIN_GLASS_OPACITY, normalizeAppearance, scrimOpacity, wallpaperGlass } from "../../src/personal/appearance/appearancePreferences.ts";
import { wallpaperDimensions } from "../../src/personal/appearance/wallpaperImage.ts";

test("Personal appearance restricts custom data to the supported colors, ranges and choices", () => {
  const result = normalizeAppearance({
    light: { scene: "photo", photo: new Blob(["<svg/>"], { type: "image/svg+xml" }), color: "url(https://example.invalid)", dim: -1, x: 200, blur: 90, scale: 240 },
    dark: { scene: "gradient", color: "#ab12cd", secondColor: "#123456" }, opacity: 29, sidebarOpacity: 0, accent: "unknown",
  });
  assert.equal(result.light.scene, "default");
  assert.equal(result.light.color, defaultAppearance().light.color);
  assert.equal(result.light.dim, 0);
  assert.equal(result.light.x, 100);
  assert.equal(result.light.blur, 12);
  assert.equal(result.dark.secondColor, "#123456");
  assert.equal(result.opacity, MIN_GLASS_OPACITY);
  assert.equal(result.sidebarOpacity, MIN_GLASS_OPACITY);
  assert.equal(result.light.scale, 175);
  assert.equal(result.dark.scale, 100);
  assert.equal(normalizeAppearance({}).sidebarOpacity, 100);
  assert.equal(result.accent, "ocean");
  const glass = wallpaperGlass({ ...result, accent: "jade" }, "dark");
  assert.equal(glass.accent, "jade");
  assert.equal(glass.light, result.light);
  assert.equal(glass.dark.fit, "cover");
  assert.equal(glass.dark.dim, 0);
  assert.ok(glass.glass && glass.opacity < 80 && glass.sidebarOpacity < 80);
});

test("Personal appearance persists light and dark preferences and binary photos separately from workspaces", async t => {
  const f = indexedFixture(t), original = await readOrSaveAppearance(f.factory);
  const photo = new Blob(["synthetic bytes"], { type: "image/webp" });
  const next = { ...original.settings, sidebarOpacity: 93,
    dark: { ...original.settings.dark, scene: "photo" as const, photo, scale: 125, x: 33 } };
  await readOrSaveAppearance(f.factory, { revision: 0, settings: next });
  const saved = await readOrSaveAppearance(f.factory);
  assert.equal(saved.revision, 1);
  assert.equal(saved.settings.dark.scene, "photo");
  assert.equal(await saved.settings.dark.photo?.text(), "synthetic bytes");
  assert.equal(saved.settings.light.scene, "default");
  assert.equal(saved.settings.light.scale, 100);
  assert.equal(saved.settings.dark.scale, 125);
  assert.equal(saved.settings.dark.x, 33);
  assert.equal(saved.settings.sidebarOpacity, 93);
  assert.deepEqual((await f.factory.databases()).map(db => db.name), [APPEARANCE_DATABASE]);
});

test("concurrent appearance saves cannot overwrite the newer revision", async t => {
  const f = indexedFixture(t), original = await readOrSaveAppearance(f.factory);
  const save = (accent: "jade" | "violet") => readOrSaveAppearance(f.factory, { ...original, settings: { ...original.settings, accent } });
  const [a, b] = await Promise.allSettled([save("jade"), save("violet")]);
  assert.equal([a, b].filter(result => result.status === "fulfilled").length, 1);
  const winner = a.status === "fulfilled" ? "jade" : "violet";
  assert.equal((await readOrSaveAppearance(f.factory)).settings.accent, winner);
});

test("an aborted appearance save leaves the previous snapshot intact", async t => {
  const f = indexedFixture(t), start = await readOrSaveAppearance(f.factory);
  await readOrSaveAppearance(f.factory, start);
  const saved = await readOrSaveAppearance(f.factory);
  const put = IDBObjectStore.prototype.put;
  const interception = t.mock.method(IDBObjectStore.prototype, "put", function (this: IDBObjectStore, ...args: Parameters<typeof put>) {
    const request = put.apply(this, args);
    request.onsuccess = () => this.transaction.abort();
    return request;
  });
  await assert.rejects(readOrSaveAppearance(f.factory, { ...saved, settings: { ...saved.settings, glass: true } }));
  interception.mock.restore();
  assert.deepEqual(await readOrSaveAppearance(f.factory), saved);
});

function png(w: number, h: number) {
  const data = new DataView(new ArrayBuffer(33));
  [0x89504e47, 0x0d0a1a0a, 13, 0x49484452, w, h].forEach((value, i) => data.setUint32(i * 4, value));
  return data.buffer;
}

test("wallpaper headers admit bounded PNG, JPEG and WebP dimensions", () => {
  assert.deepEqual(wallpaperDimensions(png(640, 480), "image/png"), { width: 640, height: 480 });
  const jpeg = new Uint8Array(32);
  jpeg.set([0xff,0xd8,0xff,0xc0,0,11,8,0x01,0xe0,0x02,0x80]);
  assert.deepEqual(wallpaperDimensions(jpeg.buffer, "image/jpeg"), { width: 640, height: 480 });
  const webp = new DataView(new ArrayBuffer(30));
  for (const [offset, value] of [[0,0x52494646],[8,0x57454250],[12,0x56503858]]) webp.setUint32(offset, value);
  webp.setUint32(4, 22, true);
  webp.setUint8(24, 39); webp.setUint8(27, 29);
  assert.deepEqual(wallpaperDimensions(webp.buffer, "image/webp"), { width: 40, height: 30 });
});

test("wallpaper inspection rejects forged types, truncated input and oversized decoded images", () => {
  assert.throws(() => wallpaperDimensions(png(640, 480), "image/jpeg"));
  assert.throws(() => wallpaperDimensions(png(7200, 7100), "image/png"));
  assert.throws(() => wallpaperDimensions(png(12000, 400), "image/png"));
  assert.throws(() => wallpaperDimensions(new Uint8Array([0xff, 0xd8]).buffer, "image/jpeg"));
  assert.throws(() => wallpaperDimensions(png(1, 1), "image/svg+xml"));
});

test("photo scrims keep the Personal accent and muted text readable against extreme backgrounds", () => {
  const intensity = (channel: number) => {
    const value = channel / 255;
    return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
  };
  const luminance = (rgb: number[]) => rgb.reduce((sum, channel, i) => sum + intensity(channel) * [.2126, .7152, .0722][i], 0);
  for (const palette of ["dark", "light"] as const) {
    const tone = palette === "dark" ? [16,20,28] : [244,246,249];
    const opposite = palette === "dark" ? 255 : 0;
    const photo = { ...defaultAppearance()[palette], scene: "photo" as const, dim: 0 };
    const solid = scrimOpacity(photo, palette);
    const glass = scrimOpacity(photo, palette, true);
    assert.ok(1 - glass > .5, "The wallpaper remains visible between surfaces");
    const surface = MIN_GLASS_OPACITY / 100;
    const mixes = [solid, glass + (1 - glass) * surface];
    const muted = palette === "dark" ? "#a0aec0" : "#3c4e65";
    for (const hex of [muted, ...Object.values(accentColors[palette])]) {
      const foreground = luminance(hex.slice(1).match(/../g)!.map(value => Number.parseInt(value, 16)));
      for (const alpha of mixes) {
        const background = luminance(tone.map(value => alpha * value + (1 - alpha) * opposite));
        const ratio = (Math.max(foreground, background) + .05) / (Math.min(foreground, background) + .05);
        assert.ok(ratio >= 4.5, palette + " " + hex + " " + ratio);
      }
    }
  }
});
