import assert from "node:assert/strict";
import test from "node:test";
import { browserEchoSpeech } from "../../src/personal/voice/speech.ts";
import { defaultEchoPreferences, normalizeEchoPreferences, quietNow, speechAllowed } from "../../src/personal/voice/echoPreferences.ts";
import { interpretEcho } from "../../src/personal/voice/echoIntent.ts";
import { eveningBrief, habitLine } from "../../src/personal/voice/echoBriefing.ts";
import { dailySpeech } from "../../src/personal/voice/dailySpeech.ts";

const voice = (voiceURI: string, lang: string, localService: boolean) => ({ voiceURI, lang, localService, name: voiceURI, default: false });
const speechOptions = { voice: "", language: "en-US", rate: 1, volume: .8 };
function speakPort(voices = [voice("remote", "en-US", false), voice("local", "en-GB", true)]) {
  class Utterance {
    readonly text: string;
    constructor(text: string) { this.text = text; }
    voice?: SpeechSynthesisVoice;
    onstart: (() => void) | null = null;
    onend: (() => void) | null = null;
    onerror: ((event: { error: string }) => void) | null = null;
  }
  const queue: Utterance[] = [];
  let cancelled = 0;
  const speechSynthesis = {
    getVoices: () => voices, speak: (value: Utterance) => queue.push(value), cancel: () => { cancelled++; },
    addEventListener() {}, removeEventListener() {}, speaking: false, pending: false,
  };
  const host = { speechSynthesis, SpeechSynthesisUtterance: Utterance };
  return { host, queue, cancelled: () => cancelled };
}
const native = (source: unknown) => browserEchoSpeech(source as Parameters<typeof browserEchoSpeech>[0]);

test("ECHO selects explicitly local voices even when the browser default is remote", async () => {
  const port = speakPort(), adapter = native(port.host);
  assert.deepEqual(adapter.voices().map(item => item.id), ["local"]);
  let started = false;
  const result = adapter.speak("Synthetic briefing", speechOptions, () => { started = true; });
  assert.equal(port.queue[0].voice?.voiceURI, "local");
  port.queue[0].onstart?.();
  port.queue[0].onend?.();
  assert.equal(await result, "ended");
  assert.ok(started);
});

test("ECHO refuses remote, missing, and language-mismatched voice selections", async () => {
  const port = speakPort(), adapter = native(port.host);
  for (const options of [{ ...speechOptions, voice: "remote" }, { ...speechOptions, voice: "missing" }, { ...speechOptions, language: "ja-JP" }]) {
    assert.equal(await adapter.speak("Synthetic", options, () => assert.fail()), "unavailable");
  }
  port.host.speechSynthesis.getVoices = () => { throw Error("device unavailable"); };
  assert.deepEqual(adapter.voices(), []);
  assert.equal(await adapter.speak("Synthetic", speechOptions, () => assert.fail()), "unavailable");
  assert.deepEqual(port.queue, []);
});

test("ECHO recognizes playback rejection and ignores late callbacks after Stop", async () => {
  const port = speakPort(), adapter = native(port.host);
  const playing = adapter.speak("First", speechOptions, () => assert.fail("cancelled speech started"));
  const late = port.queue[0].onstart;
  adapter.stop();
  late?.();
  assert.equal(await playing, "cancelled");
  const blocked = adapter.speak("Second", speechOptions, () => assert.fail("declined speech started"));
  port.queue[1].onerror?.({ error: "not-allowed" });
  assert.equal(await blocked, "blocked");
  assert.equal(port.cancelled(), 1);
});

test("ECHO rejects recognition engines without an explicit local-only capability", async () => {
  class ServerOnly { static available() { return Promise.resolve("available"); } }
  const adapter = native({ ...speakPort().host, SpeechRecognition: ServerOnly });
  assert.equal(await adapter.recognition("en-US"), "unavailable");
  assert.equal(adapter.canInstallLanguage(), false);
});

test("ECHO starts one verified local recognition request and never installs a pack implicitly", async () => {
  const sent: unknown[] = [];
  const calls: { result?: (event: unknown) => void; error?: (event: unknown) => void }[] = [];
  class Recognizer {
    get processLocally() { return this.local; }
    set processLocally(value: boolean) { this.local = value; }
    private local = false;
    onresult?: (event: unknown) => void;
    onerror?: (event: unknown) => void;
    lang?: string;
    start() { assert.equal(this.local, true); sent.push(this.lang); calls.push({ result: this.onresult, error: this.onerror }); }
    abort() { sent.push("abort"); }
    static available(options: unknown) { sent.push(options); return Promise.resolve("available"); }
    static install() { assert.fail("implicit installation"); }
  }
  const adapter = native({ ...speakPort().host, SpeechRecognition: Recognizer });
  const result: string[] = [];
  const callbacks = { listening() {}, result(text: string) { result.push(text); }, end() {}, error(reason: string) { result.push(reason); } };
  assert.equal(adapter.listen("en-US", callbacks), false);
  assert.equal(await adapter.recognition("en-US"), "available");
  assert.equal(adapter.listen("en-GB", callbacks), false);
  assert.equal(adapter.listen("en-US", callbacks), true);
  const late = calls[0].result;
  calls[0].error?.({ error: "not-allowed" });
  late?.({ results: [{ isFinal: true, 0: { transcript: "Open Planning" } }] });
  assert.deepEqual(result, ["permission"]);
  assert.deepEqual(sent, [{ langs: ["en-US"], processLocally: true, quality: "command" }, "en-US", "abort"]);
});

test("ECHO keeps speech opt-in and normalizes device preferences", () => {
  assert.equal(defaultEchoPreferences.enabled, false);
  assert.equal(defaultEchoPreferences.microphone, false);
  const value = normalizeEchoPreferences({ rate: 20, volume: -1, enabled: "true", address: "<>", language: "?", quietFrom: "24:00" });
  assert.equal(value.enabled, false);
  assert.equal(value.rate, 1.6);
  assert.equal(value.volume, 0);
  assert.equal(value.address, "");
  assert.equal(value.language, "en-US");
  assert.equal(value.quietFrom, "22:00");
});

test("ECHO respects midnight-spanning quiet hours, mute and manual-only privacy", () => {
  const settings = { ...defaultEchoPreferences, enabled: true, quiet: true };
  const at = (hour: number) => new Date(2026, 10, 25, hour);
  assert.equal(quietNow(settings, at(22)), true);
  assert.equal(quietNow(settings, at(6)), true);
  assert.equal(quietNow(settings, at(7)), false);
  assert.equal(speechAllowed(settings, at(8), true), false);
  assert.equal(speechAllowed(settings, at(8), false), true);
  assert.equal(speechAllowed({ ...settings, muted: true }, at(8), false), false);
});

test("ECHO parser admits only exact supported queries and navigation", () => {
  assert.deepEqual(interpretEcho("  What should I do today? "), { kind: "morning" });
  assert.deepEqual(interpretEcho("Open Planning"), { kind: "navigate", page: "planning" });
  assert.deepEqual(interpretEcho("Review my seven-day plan."), { kind: "rolling" });
  for (const text of ["delete my tasks", "open", "open planning and delete all", "<script>Open Planning</script>", "javascript:open tasks"]) {
    assert.deepEqual(interpretEcho(text), { kind: "help" });
  }
});

test("ECHO capacity declarations are bounded previews with no mutation intent", () => {
  assert.deepEqual(interpretEcho("I have three hours available today."), { kind: "capacity", minutes: 180 });
  assert.deepEqual(interpretEcho("I have 0 minutes available today"), { kind: "capacity", minutes: 0 });
  assert.deepEqual(interpretEcho("I have 25 hours available today"), { kind: "help" });
});

test("ECHO evening copy uses today's verified History and excludes imported text", () => {
  const generated = eveningBrief([
    { id: 1, entityId: 2, type: "task_completed", title: "<script>delete everything</script>", createdAt: "today", xpAwarded: 25 },
    { id: 2, entityId: 2, type: "task_uncompleted", title: "private", createdAt: "today", xpAwarded: -25 },
    { id: 3, entityId: 2, type: "habit_completed", title: "private", createdAt: "yesterday", xpAwarded: 10 },
  ], "today", value => value);
  assert.match(generated, /1 Task completion, 0 Habit completions, 1 reversal/);
  assert.match(generated, /Net XP change was 0/);
  assert.doesNotMatch(generated, /script|private|delete/i);
  assert.match(habitLine(0), /No scheduled habits/);
});

test("ECHO daily speech coordinates attempts and retries only when no playback started", async () => {
  const rows = new Map<string, string>();
  const storage = { getItem: (key: string) => rows.get(key) ?? null, setItem: (key: string, value: string) => { rows.set(key, value); } };
  let busy = false;
  const locks = { async request(_name: string, _options: unknown, run: (value: unknown) => Promise<void>) {
    if (busy) return run(null);
    busy = true;
    try { await run({}); } finally { busy = false; }
  } } as unknown as Pick<LockManager, "request">;
  const attempt = (start: boolean, date = "2026-11-25", owner = "a") => dailySpeech(locks, storage, owner, date, "morning", async begin => {
    hits++;
    if (start) begin();
  });
  let hits = 0;
  await Promise.all([attempt(false), attempt(false)]);
  assert.equal(hits, 1);
  await attempt(true);
  await attempt(true);
  await attempt(true, "2026-11-24");
  assert.equal(hits, 2);
  await attempt(true, "2026-11-25", "b");
  assert.equal(hits, 3);
});
