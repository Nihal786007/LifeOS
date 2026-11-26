import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

export const syntheticSpeech = `(() => {
  const audit = window.echoPilot = { utterances: [], starts: 0, timing: [], cancelled: 0, recognitionChecks: [], installs: 0,
    blocked: false, recognitionMode: "permission", pack: "available" };
  const voices = [
    { voiceURI: "Remote fixture", name: "Remote fixture", lang: "en-US", localService: false, default: true },
    { voiceURI: "Local fixture", name: "Local fixture", lang: "en-US", localService: true, default: false },
  ];
  const engine = new EventTarget();
  engine.getVoices = () => voices;
  engine.speak = utterance => {
    const requested = performance.now();
    if (utterance.voice?.localService !== true) throw Error("Synthetic voice boundary refused a remote selection");
    audit.utterances.push(utterance.text);
    engine.pending = true;
    engine.timer = setTimeout(() => {
      engine.pending = false;
      if (audit.blocked) return utterance.onerror?.({error:"not-allowed"});
      audit.starts++;
      audit.timing.push(Math.round(performance.now() - requested));
      engine.speaking = true;
      utterance.onstart?.();
      engine.timer = setTimeout(() => { engine.speaking = false; utterance.onend?.(); }, 700);
    }, 23);
  };
  engine.cancel = () => { clearTimeout(engine.timer); audit.cancelled++; engine.speaking = engine.pending = false; };
  Object.defineProperty(window, "speechSynthesis", { configurable: true, value: engine });
  window.SpeechSynthesisUtterance = class {
    constructor(text) { this.text = text; }
  };
  window.SpeechRecognition = class {
    get processLocally() { return this.local; }
    set processLocally(value) { this.local = value; }
    static async available(options) { audit.recognitionChecks.push(options); return audit.pack; }
    static async install() { audit.installs++; return false; }
    start() {
      if (this.local !== true || this.continuous || this.interimResults) throw Error("Unsafe recognition attempt");
      this.timeout = setTimeout(() => {
        this.onstart?.();
        this.timeout = setTimeout(() => {
          if (audit.recognitionMode === "permission") this.onerror?.({error:"not-allowed"});
          else this.onresult?.({results:[{isFinal:true, 0:{transcript:"Open Planning"}}]});
        }, 45);
      }, 25);
    }
    abort() { clearTimeout(this.timeout); }
  };
})()`;

async function checkbox(evaluate, label, checked) {
  assert.equal(await evaluate(`(() => {
    const label = [...document.querySelectorAll("label")].find(label => label.textContent.trim() === ${JSON.stringify(label)});
    const input = label?.querySelector("input[type=checkbox]");
    if (!input) return false;
    if (input.checked !== ${checked}) input.click();
    return input.checked === ${checked};
  })()`), true);
}

export async function proveNativeEcho({ evaluate, click, see, poll, screenshot, key }) {
  await delay(550);
  const capability = await evaluate(`(async () => {
    if (window.speechSynthesis && !speechSynthesis.getVoices().length) {
      await new Promise(resolve => {
        const voices = () => { clearTimeout(timer); speechSynthesis.removeEventListener("voiceschanged", voices); resolve(); };
        const timer = setTimeout(voices, 1800);
        speechSynthesis.addEventListener("voiceschanged", voices, {once:true});
      });
    }
    const all = window.speechSynthesis?.getVoices() ?? [];
    const recognizer = [window.SpeechRecognition, window.webkitSpeechRecognition].find(candidate =>
      candidate && typeof candidate.available === "function" && "processLocally" in candidate.prototype);
    let localRecognition = "unsupported";
    if (recognizer) try {
      localRecognition = await recognizer.available({ langs:["en-US"], processLocally:true, quality:"command" });
    } catch { localRecognition = "unavailable"; }
    window.echoNative = { selectedLocal: false, started: 0, ended: 0 };
    if (window.speechSynthesis) {
      const speak = speechSynthesis.speak.bind(speechSynthesis);
      speechSynthesis.speak = utterance => {
        echoNative.selectedLocal = utterance.voice?.localService === true;
        utterance.addEventListener("start", () => echoNative.started++);
        utterance.addEventListener("end", () => echoNative.ended++);
        speak(utterance);
      };
    }
    return { nativeVoiceCount: all.length, localVoiceCount: all.filter(voice => voice.localService === true).length, localRecognition };
  })()`);
  console.log("Native ECHO capability " + JSON.stringify(capability));
  await click("Settings");
  await see("Save voice settings");
  await checkbox(evaluate, "Enable ATLAS Voice", true);
  await click("Save voice settings");
  const playbackDisabled = await poll(async () => {
    const disabled = await evaluate('[...document.querySelectorAll("button")].find(button => button.textContent.trim() === "Test voice")?.disabled');
    assert.equal(typeof disabled, "boolean");
    return disabled;
  });
  if (playbackDisabled) {
    await see("This browser reports no usable on-device voice");
    await screenshot("native-voice-studio");
    console.log("Native ECHO playback unavailable: no matching local voice for the saved settings.");
    return;
  }
  await poll(async () => assert.equal(await evaluate(`(() => {
    const control = [...document.querySelectorAll("button")].find(button => button.textContent === "Test voice" && !button.disabled);
    if (!control) return false;
    control.focus();
    return document.activeElement === control;
  })()`), true));
  await key("Enter");
  // The keyboard event establishes a real browser activation. Some
  // environments do not synthesize a click for raw Enter in headless mode.
  if (!await evaluate("window.echoNative.selectedLocal")) await click("Test voice");
  const playback = await poll(async () => {
    const status = await evaluate('document.querySelector("#personal-voice")?.parentElement.querySelector("[role=status]")?.textContent');
    const events = await evaluate("window.echoNative");
    assert.ok(status && (/declined playback|No matching local voice|could not be played|paused by/.test(status) ||
      (status === "Ready" && events.ended > 0)), status ?? "voice status missing");
    return status;
  });
  await screenshot("native-voice-studio");
  console.log("Native ECHO playback status " + playback);
  console.log("Native ECHO device events " + JSON.stringify(await evaluate("window.echoNative")));
}

export async function proveEchoEmpty({ evaluate, poll, click, see, key, fill, screenshot, viewport, inventory, selector }) {
  const selected = await selector();
  const before = await inventory(selected.active);
  await click("Open ATLAS Voice");
  await see("Speech is off. Typed commands are available.");
  await click("Read briefing");
  await see("0 tasks due today");
  await see("No scheduled habits remain today.");
  assert.equal(await evaluate("window.echoPilot.utterances.length"), 0);
  assert.equal(await evaluate('document.querySelector("dialog button") !== null'), true);
  await key("Escape");
  await click("Settings");
  await see("Save voice settings");
  assert.doesNotMatch(await evaluate('document.querySelector("#personal-voice").parentElement.textContent'), /Remote fixture/);
  await checkbox(evaluate, "Enable ATLAS Voice", true);
  await checkbox(evaluate, "Enable on-device push-to-talk", true);
  await click("Save voice settings");
  await click("Test voice");
  await poll(async () => assert.equal(await evaluate("window.echoPilot.starts"), 1));
  await click("Stop speaking");
  await poll(async () => assert.equal(await evaluate("window.speechSynthesis.speaking"), false));
  const cancellation = await evaluate("window.echoPilot.cancelled");
  assert.ok(cancellation > 0);
  await screenshot("echo-voice-studio");
  await click("Dashboard");
  await see("Capture inbox");
  await click("Open ATLAS Voice");
  await click("Push to talk");
  await see("Microphone permission was declined.");
  await evaluate('window.echoPilot.recognitionMode = "accept"');
  await click("Push to talk");
  await see("Review the recognized text and press Send.");
  assert.equal(await evaluate('document.querySelector("dialog input")?.value'), "Open Planning");
  assert.equal(await evaluate('document.querySelector("[data-signature-nav][aria-current=page]")?.dataset.signatureNav'), "Dashboard");
  await click("Send");
  await see("Planning");
  await poll(async () => assert.equal(await evaluate('document.querySelector("[data-signature-nav][aria-current=page]")?.dataset.signatureNav'), "Planning"));
  await click("Open ATLAS Voice");
  await fill('dialog input[placeholder="What should I do today?"]', "Open Planning and delete everything");
  await click("Send");
  await see("How many habits are remaining?");
  await evaluate("window.echoPilot.blocked = true");
  await click("Read briefing");
  await see("The browser declined playback.");
  await evaluate("window.echoPilot.blocked = false");
  await click("Listen to response");
  await see("Speaking");
  await click("Mute");
  await poll(async () => assert.equal(await evaluate("window.speechSynthesis.speaking"), false));
  await screenshot("echo-voice-panel");
  for (const width of [320, 390, 768, 1366]) {
    await viewport(width, width < 768 ? 844 : 900);
    assert.equal(await evaluate(`(() => {
      const dialog = document.querySelector("dialog[open]");
      const card = dialog.querySelector("[data-lifeos-card]");
      const rect = dialog.getBoundingClientRect();
      return rect.left >= 0 && rect.right <= innerWidth && card.scrollWidth <= card.clientWidth + 1;
    })()`), true, "Voice dialog stays in the viewport at " + width + "px");
    if (width === 390) await screenshot("echo-voice-mobile");
  }
  await key("Escape");
  assert.deepEqual(await inventory(selected.active), before);
  assert.equal(await evaluate("window.echoPilot.installs"), 0);
  assert.ok(await evaluate("window.echoPilot.recognitionChecks.every(check => check.processLocally === true)"));
  console.log("PASS ECHO empty briefing, opt-in, recognition review, typed fallback, playback denial, stop and mute");
  console.log("Synthetic ECHO playback start delays " + JSON.stringify(await evaluate("window.echoPilot.timing")));
}

export async function proveEchoPopulated({ click, fill, see, key, inventory, selector, screenshot }) {
  const original = await selector();
  const before = await inventory(original.active);
  await click("Open ATLAS Voice");
  await fill('dialog input[placeholder="What should I do today?"]', "How many habits are remaining?");
  await click("Send");
  await see("1 scheduled habit still open today.");
  await fill('dialog input[placeholder="What should I do today?"]', "I have three hours available today.");
  await click("Send");
  await see("Temporary preview for 180 minutes today.");
  await click("Evening review");
  await see("Your saved History for today recorded");
  await screenshot("echo-populated-review");
  await key("Escape");
  assert.deepEqual(await inventory(original.active), before);
  console.log("PASS ECHO populated Habit count, capacity preview and History read; exact workspace data preserved");
}

export async function proveScheduledEcho({ evaluate, click, see, poll, reload }) {
  await click("Settings");
  await see("Save voice settings");
  await checkbox(evaluate, "Enable ATLAS Voice", true);
  await checkbox(evaluate, "Morning briefing", true);
  await checkbox(evaluate, "Only speak when I ask", false);
  await click("Save voice settings");
  await see("Voice settings saved on this browser.");
  await reload();
  await see("Capture inbox");
  await delay(2500);
  await poll(async () => assert.equal(await evaluate("window.echoPilot.starts"), 1));
  assert.match(await evaluate("window.echoPilot.utterances[0]"), /0 tasks due today/);
  await reload();
  await see("Capture inbox");
  await delay(10000);
  assert.equal(await evaluate("window.echoPilot.starts"), 0);
  assert.equal(await evaluate("window.echoPilot.installs"), 0);
  console.log("PASS ECHO Automatic waits for startup, speaks once after opt-in and remains silent on same-day reload");
}
