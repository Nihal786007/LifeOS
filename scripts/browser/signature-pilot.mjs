import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

// Screencast frames come from the live Chromium compositor. The playback file
// uses its observed timing and opens locally with no network or dependencies.
export function signatureRecorder(directory) {
  let recording;
  return {
    onEvent(page, message) {
      if (message.method !== "Page.screencastFrame") return;
      const { sessionId, data, metadata } = message.params;
      void page.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
      if (!recording || recording.frames.length >= 300) return;
      const time = Math.round(metadata.timestamp * 1000);
      if (time > (recording.frames.at(-1)?.[0] ?? 0)) recording.frames.push([time, data]);
    },
    async start(page, name) {
      assert.ok(!recording);
      recording = { name, frames: [] };
      await page.send("Page.startScreencast", { format: "jpeg", quality: 72, maxWidth: 1000, maxHeight: 650, everyNthFrame: 1 });
    },
    async finish(page) {
      await page.send("Page.stopScreencast");
      const { name, frames } = recording;
      recording = undefined;
      assert.ok(frames.length >= 6, name + " should contain live motion frames");
      const normalized = frames.map(([time, frame]) => [time - frames[0][0], frame]);
      await mkdir(directory, { recursive: true });
      await writeFile(join(directory, name + ".html"), `<!doctype html>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>LifeOS Signature motion proof</title>
<body style="background:#10141c;color:#f3f7ff;font:16px system-ui;padding:1rem">
<h1>LifeOS Signature motion proof</h1><p>Synthetic workspace, Chromium compositor recording.</p>
<button type="button">Play recording</button>
<p><img alt="Recorded LifeOS interface" style="max-width:100%;height:auto"></p>
<script>
const frames = ${JSON.stringify(normalized)};
const images = frames.map(([, data]) => { const image = new Image(); image.src = "data:image/jpeg;base64," + data; return image; });
const display = document.querySelector("img");
const button = document.querySelector("button");
display.src = images[0].src;
button.onclick = () => {
  button.disabled = true;
  let start, index = 0;
  requestAnimationFrame(function play(now) {
    start ??= now;
    while (index + 1 < frames.length && frames[index + 1][0] <= now - start) index++;
    display.src = images[index].src;
    if (index + 1 < frames.length) requestAnimationFrame(play);
    else button.disabled = false;
  });
};
</script>`);
      console.log("Signature recording " + name + " " + frames.length + " frames over " + normalized.at(-1)[0] + " ms");
    },
  };
}

export async function proveFirstOpening({ evaluate, poll, screenshot }) {
  await poll(async () => assert.equal(await evaluate('document.querySelector("[data-signature-film]")?.dataset.signatureFilm'), "full"));
  assert.equal(await evaluate(`(() => {
    const stage = document.querySelector("[data-signature-film]");
    const start = [...document.querySelectorAll("button")].find(button => button.textContent === "Start fresh");
    const bounds = stage.getBoundingClientRect();
    return start && !start.closest("[inert]") && !document.querySelector("dialog[open]") &&
      bounds.x === 0 && bounds.y === 0 && bounds.width === innerWidth && bounds.height === innerHeight &&
      stage.textContent.includes("Your Personal Operating System") && stage.textContent.includes("One step closer to what matters.") &&
      document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest("[data-signature-film]") === stage;
  })()`), true);
  const timeline = await evaluate(`new Promise(resolve => {
    const stage = document.querySelector("[data-signature-film]");
    const art = stage.querySelector(".signature-film-identity");
    let previous = performance.now();
    const gaps = [], values = [];
    function sample(now) {
      gaps.push(now - previous);
      previous = now;
      if (!stage.isConnected) return resolve({ gaps, values: [...new Set(values)] });
      values.push(Math.round(Number(getComputedStyle(art).opacity) * 10));
      requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
  })`);
  assert.ok(timeline.values.includes(0) && timeline.values.includes(10), "animated identity reveals");
  const sorted = timeline.gaps.slice(1).sort((a, b) => a - b);
  console.log("Signature opening frame timings " + JSON.stringify({ frames: sorted.length,
    p95Ms: sorted[Math.floor(sorted.length * .95)], maxMs: sorted.at(-1) }));
  await screenshot("signature-ready-after-opening");
}

export async function proveRepeatOpening({ evaluate, poll, key }) {
  await poll(async () => assert.equal(await evaluate('document.querySelector("[data-signature-film]")?.dataset.signatureFilm'), "short"));
  await key("Escape");
  await poll(async () => assert.equal(await evaluate('Boolean(document.querySelector("[data-signature-film]"))'), false));
}

export async function proveSignatureControls({ evaluate, poll, click, key, fill, viewport, screenshot, send }) {
  await click("Settings");
  const picker = 'fieldset:has(button[data-lifeos-button]) select:has(option[value="automatic"])';
  const saved = () => poll(async () => assert.equal(await evaluate(
    '[...document.querySelectorAll("button")].find(button => button.textContent === "Save appearance")?.disabled'), true));
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await viewport(390, 844);
  await click("Replay opening");
  await poll(async () => assert.equal(await evaluate('document.querySelector("[data-signature-film]")?.dataset.signatureFilm'), "still"));
  assert.equal(await evaluate('document.querySelector("[data-signature-film]").getAnimations({subtree:true}).length'), 0);
  await click("Skip opening");
  await poll(async () => assert.equal(await evaluate('Boolean(document.querySelector("[data-signature-film]"))'), false));
  await send("Emulation.setEmulatedMedia", { features: [] });
  await viewport(1366);
  await fill(picker, "off");
  await click("Save appearance");
  await saved();
  await send("Page.reload");
  await poll(async () => assert.equal(await evaluate('Boolean(document.querySelector("[data-personal-shell]"))'), true));
  await delay(1200);
  assert.equal(await evaluate('Boolean(document.querySelector("[data-signature-film]"))'), false);
  await click("Settings");
  assert.equal(await evaluate(`document.querySelector(${JSON.stringify(picker)})?.value`), "off");
  await fill(picker, "automatic");
  await click("Save appearance");
  await saved();
  await click("Replay opening");
  await poll(async () => assert.equal(await evaluate('document.querySelector("[data-signature-film]")?.dataset.signatureFilm'), "full"));
  await delay(4050);
  await screenshot("signature-opening-identity");
  await key("Escape");
  await viewport(390, 844);
  await click("Replay opening");
  await poll(async () => assert.equal(await evaluate('document.querySelector("[data-signature-film]")?.dataset.signatureFilm'), "full"));
  assert.equal(await evaluate('document.querySelector("[data-signature-film]").getBoundingClientRect().width'), 390);
  await delay(4050);
  await screenshot("signature-opening-mobile");
  await click("Skip opening");
  await viewport(1366);
  await click("Dashboard");
}

export async function proveSignatureInteractions({ evaluate, poll, click, screenshot, send }) {
  const dispatchMouse = (type, coordinates, options) => send("Input.dispatchMouseEvent", { type, ...coordinates, ...options });
  const point = label => poll(async () => {
    const center = await evaluate(`(() => {
    const button = [...document.querySelectorAll("button")].find(button => button.getClientRects().length &&
      (button.getAttribute("aria-label") === ${JSON.stringify(label)} || button.innerText.trim() === ${JSON.stringify(label)}));
    if (!button) return null;
    button.scrollIntoView({ block: "nearest" });
    const bounds = button.getBoundingClientRect();
    return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
    })()`);
    assert.ok(center, label + " control is visible");
    return center;
  });
  await click("Dashboard");
  const edit = await point("Edit dashboard");
  await dispatchMouse("mouseMoved", edit);
  await poll(async () => assert.ok(await evaluate('document.querySelector("[data-lifeos-button]:hover")?.innerText.includes("Edit dashboard")')));
  await delay(170);
  const control = 'document.querySelector("[data-lifeos-button]:hover")';
  assert.match(await evaluate(`getComputedStyle(${control}).transform`), /-1\)$/);
  await dispatchMouse("mousePressed", edit, { button: "left", buttons: 1, clickCount: 1 });
  await delay(170);
  assert.match(await evaluate(`getComputedStyle(${control}).transform`), /, 1\)$/);
  await dispatchMouse("mouseReleased", { x: 1024, y: 1 }, { button: "left", clickCount: 1 });
  await click("Collapse sidebar");
  await poll(async () => assert.equal(await evaluate('Boolean(document.querySelector("[data-aurora-sidebar][data-collapsed]"))'), true));
  await delay(230);
  assert.equal(await evaluate('document.querySelector("[data-collapsed] [data-signature-nav=\'ATLAS brief\'] .signature-atlas-signal")?.checkVisibility()'), true);
  await dispatchMouse("mouseMoved", await point("Tasks"));
  assert.equal(await evaluate('getComputedStyle(document.querySelector("[data-signature-nav]:hover"), "::after").content'), '"Tasks"');
  await screenshot("signature-compact-sidebar");
  await click("Expand sidebar");
  await click("Planning");
  await poll(async () => assert.ok(await evaluate('document.querySelector("[data-signature-nav][aria-current=page]")?.dataset.signatureNav === "Planning"')));
  await delay(300);
  await click("Dashboard");
  await delay(300);
}
