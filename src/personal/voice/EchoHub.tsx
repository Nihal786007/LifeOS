import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AtlasSignal } from "../../components/atlas/AtlasSignal";
import Button from "../../components/ui/Button";
import Modal from "../../components/ui/Modal";
import { useWorkspace } from "../../workspace/workspaceContext";
import { useAtlasCanonicalState } from "../../atlas/state/useAtlasCanonicalState";
import { primeClock } from "../../atlas/prime/lifeSnapshot";
import type { AtlasAIOrchestrator } from "../../atlas/orchestration/AtlasAIOrchestrator";
import type { PersonalWorkspace } from "../personalRegistry";
import type { FocusVoiceEvent } from "./EchoEntry";
import { browserEchoSpeech, type RecognitionAvailability } from "./speech";
import { echoPreferencesKey, normalizeEchoPreferences, readDeviceEchoPreferences, speechAllowed, type EchoPreferences } from "./echoPreferences";
import { interpretEcho, type EchoIntent } from "./echoIntent";
import { readEchoWorkspace } from "./readEchoWorkspace";
import { dailySpeech } from "./dailySpeech";
import { EchoStudio } from "./EchoStudio";

const promptHelp = "Try “Read my morning briefing,” “How many habits are remaining?”, “Open Planning,” “Read my plan details,” or “Review my seven-day plan.”";
const permissionMessage = "The browser declined playback. Use Listen to response to try again.";

export default function EchoHub({ workspace, orchestrator, page, studio, open, audioPilot, focusEvent, navigate, close, retain }: {
  workspace: PersonalWorkspace;
  orchestrator: Pick<AtlasAIOrchestrator, "buildDeterministicPackage">;
  page: string;
  studio: HTMLDivElement | null;
  open: boolean;
  audioPilot: boolean;
  focusEvent?: FocusVoiceEvent;
  navigate(page: string): void;
  close(): void;
  retain(): void;
}) {
  const scope = useWorkspace();
  const base = useAtlasCanonicalState();
  const [speech] = useState(() => browserEchoSpeech(audioPilot ? window : { speechSynthesis: undefined }));
  const [settings, setSettings] = useState(readDeviceEchoPreferences);
  const [voices, setVoices] = useState(speech.voices);
  const [microphone, setMicrophone] = useState<RecognitionAvailability>("unavailable");
  const [status, setStatus] = useState("Ready");
  const [phase, setPhase] = useState<"ready" | "reading" | "opening-mic" | "listening" | "speaking" | "error">("ready");
  const [command, setCommand] = useState("");
  const [response, setResponse] = useState("");
  const [fallback, setFallback] = useState(false);
  const canSpeak = voices.some(voice => (!settings.voice || voice.id === settings.voice) &&
    voice.language.toLowerCase().split("-")[0] === settings.language.toLowerCase().split("-")[0]);
  const turn = useRef(0);
  const focusActive = useRef(true);
  const playbackKind = useRef<"briefing" | "focus" | null>(null);
  const ready = useRef(false);
  const latest = useRef(settings);
  const route = useRef(page);
  const processedFocus = useRef(focusEvent);
  const startupAttempted = useRef(false);

  function current(ticket: number) { return ready.current && scope.isCurrent() && turn.current === ticket && !document.hidden; }
  function interrupt(message = "Ready") {
    turn.current++;
    playbackKind.current = null;
    speech.stop();
    speech.stopListening();
    setStatus(message);
    setPhase("ready");
    setFallback(false);
    return turn.current;
  }
  function save(next: EchoPreferences) {
    const sanitized = normalizeEchoPreferences(next);
    try {
      localStorage.setItem(echoPreferencesKey, JSON.stringify(sanitized));
      latest.current = sanitized;
      setSettings(sanitized);
      interrupt("Voice settings saved on this browser.");
    } catch { interrupt("Voice settings could not be saved in this browser."); }
  }
  const reset = useEffectEvent((message?: string) => interrupt(message));
  const invalidate = useEffectEvent(() => { turn.current++; });
  useLayoutEffect(() => { route.current = page; }, [page]);
  useLayoutEffect(() => () => { speech.stopListening(); speech.stop(); }, [speech]);
  useEffect(() => {
    ready.current = true;
    const update = () => setVoices(speech.voices());
    const stopVoices = speech.watchVoices(update);
    let focusRead = 0;
    const refreshFocus = () => {
      const request = ++focusRead;
      void workspace.focus.read(scope).then(value => {
        if (request !== focusRead || !ready.current || !scope.isCurrent()) return;
        focusActive.current = Boolean(value);
        if (value && playbackKind.current === "briefing") reset("Briefing paused during Focus.");
      }, () => { if (request === focusRead) focusActive.current = true; });
    };
    const subscription = workspace.database.subscribe("focus-active-sessions", refreshFocus);
    refreshFocus();
    const hide = () => {
      reset("Voice paused while this tab is hidden.");
      setCommand("");
      setResponse("");
    };
    const visibility = () => { if (document.hidden) hide(); };
    const storage = (event: StorageEvent) => {
      if (event.key !== echoPreferencesKey && event.key !== null) return;
      const next = readDeviceEchoPreferences();
      latest.current = next;
      setSettings(next);
      reset();
    };
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", hide);
    window.addEventListener("storage", storage);
    return () => {
      ready.current = false;
      focusRead++;
      invalidate();
      speech.stopListening();
      speech.stop();
      stopVoices();
      subscription();
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("storage", storage);
    };
  }, [scope, speech, workspace]);
  useEffect(() => {
    if (!audioPilot || !open || !settings.enabled || !settings.microphone) return;
    let active = true;
    void speech.recognition(settings.language).then(availability => { if (active) setMicrophone(availability); });
    return () => { active = false; };
  }, [audioPilot, open, settings.enabled, settings.language, settings.microphone, speech]);

  async function play(text: string, ticket: number, automatic = false, focusNotice = false, onStart?: () => void) {
    const policy = latest.current;
    if (!audioPilot || !current(ticket)) return;
    if (!speechAllowed(policy, new Date(), automatic) || (focusActive.current && !focusNotice) ||
      (automatic && !focusNotice && route.current !== "dashboard") ||
      (automatic && document.querySelector("dialog[open], [data-signature-film]"))) {
      setStatus("Speech is paused by your voice settings or Focus.");
      setPhase("ready");
      return;
    }
    setStatus("Preparing local playback…");
    playbackKind.current = focusNotice ? "focus" : "briefing";
    const status = await speech.speak(policy.address && !focusNotice ? `${policy.address}. ${text}` : text, policy, () => {
      if (!current(ticket)) return;
      onStart?.();
      setPhase("speaking");
      setStatus("Speaking");
      setFallback(false);
    });
    if (!current(ticket)) return;
    playbackKind.current = null;
    setPhase(status === "error" || status === "unavailable" ? "error" : "ready");
    setStatus(status === "blocked" ? permissionMessage : status === "unavailable" ? "No matching local voice is available." :
      status === "error" ? "Local speech could not be played." : "Ready");
    if (automatic && status === "blocked" && !focusNotice) setFallback(true);
  }

  async function execute(intent: EchoIntent, automatic = false, onStart?: () => void) {
    if (!ready.current || !scope.isCurrent() || document.hidden ||
        (automatic && !speechAllowed(latest.current, new Date(), true))) return;
    const ticket = interrupt();
    if (!current(ticket)) return;
    if (intent.kind === "stop") { setStatus("Voice stopped."); return; }
    if (intent.kind === "navigate") { setCommand(""); close(); navigate(intent.page); return; }
    if (intent.kind === "help") { setResponse(promptHelp); return; }
    setPhase("reading");
    setStatus("Reading saved workspace data…");
    try {
      const text = await readEchoWorkspace(intent, base, workspace, scope, orchestrator);
      if (!current(ticket)) return;
      setResponse(text);
      if (!audioPilot || !speechAllowed(latest.current, new Date(), automatic)) {
        setPhase("ready");
        setStatus("Response ready in text.");
        return;
      }
      await play(text, ticket, automatic, false, onStart);
    } catch {
      if (current(ticket)) { setPhase("error"); setStatus("The workspace could not be read."); }
    }
  }
  const startup = useEffectEvent(() => {
    if (startupAttempted.current || open || page !== "dashboard" || focusActive.current || document.hidden) return;
    const now = new Date();
    const prefs = latest.current;
    if (!speechAllowed(prefs, now, true) || document.querySelector("dialog[open], [data-signature-film]")) return;
    const kind = now.getHours() < 12 ? prefs.morning ? "morning" : null : now.getHours() >= 18 && prefs.evening ? "evening" : null;
    if (!kind) return;
    startupAttempted.current = true;
    void dailySpeech(navigator.locks, localStorage, scope.key, primeClock(now).date, kind, onStart =>
      execute({ kind }, true, onStart)).catch(() => { /* Automatic speech requires a writable local marker. */ });
  });
  useEffect(() => {
    if (!audioPilot || !settings.enabled || settings.privacy || (!settings.morning && !settings.evening)) return;
    const timer = window.setTimeout(startup, 7700);
    return () => window.clearTimeout(timer);
  }, [audioPilot, settings.enabled, settings.privacy, settings.morning, settings.evening]);
  const announceFocus = useEffectEvent((event: FocusVoiceEvent | undefined) => {
    if (!audioPilot || !event || processedFocus.current === event) return;
    processedFocus.current = event;
    if (!latest.current.focus || !speechAllowed(latest.current, new Date(), true)) return;
    const ticket = interrupt();
    void play(event.kind === "started" ? "Your Focus session has started." : "Your Focus session was saved.", ticket, true, true);
  });
  useEffect(() => announceFocus(focusEvent), [focusEvent]);

  function startMic() {
    if (!audioPilot || !settings.enabled || !settings.microphone || settings.muted || microphone !== "available") return;
    const ticket = interrupt("Opening the local microphone…");
    setPhase("opening-mic");
    const started = speech.listen(settings.language, {
      listening() { if (current(ticket)) { setPhase("listening"); setStatus("Listening on this device…"); } },
      result(text) {
        if (!current(ticket)) return;
        setCommand(text);
        setPhase("ready");
        setStatus("Review the recognized text and press Send.");
      },
      end() { if (current(ticket)) { setPhase("ready"); setStatus("Microphone closed."); } },
      error(reason) {
        if (!current(ticket)) return;
        setPhase("error");
        setStatus(reason === "permission" ? "Microphone permission was declined. You can still type." : "Local recognition failed. You can still type.");
      },
    });
    if (!started) { setPhase("error"); setStatus("Local recognition could not start. You can still type."); }
  }
  async function install() {
    if (!audioPilot || !settings.enabled || !settings.microphone || microphone !== "downloadable") return;
    const ticket = interrupt("Requesting the browser’s language pack…");
    const installed = await speech.installLanguage(settings.language);
    if (!current(ticket)) return;
    const available = await speech.recognition(settings.language);
    if (current(ticket)) {
      setMicrophone(available);
      setStatus(installed ? "Language pack request completed." : "The browser could not install the local language pack.");
    }
  }
  function dismiss() { interrupt(); setCommand(""); setResponse(""); setFallback(false); close(); }
  const localVoiceStatus = !audioPilot ? "Typed commands and text briefings are available. Audio and microphone access are paused in this release." :
    !settings.enabled ? "Speech is off. Typed commands are available." :
      !canSpeak ? "No matching local synthesis voice is available for the saved settings." : "Speech uses a voice installed on this device.";
  const usingMicrophone = phase === "opening-mic" || phase === "listening";
  return <>
    {studio && createPortal(audioPilot ? <EchoStudio key={JSON.stringify(settings)} settings={settings} voices={voices} save={next => { retain(); save(next); }} status={status}
      test={() => void play("ATLAS Voice is ready on this device.", interrupt())} stop={() => interrupt("Voice stopped.")}
      briefing={() => void execute({ kind: "morning" })} response={response}
      listen={() => void play(response, interrupt())} /> : <p id="personal-voice" className="text-sm text-lifeos-text-secondary">{localVoiceStatus}</p>, studio)}
    {!open && fallback && <Button className="echo-status" variant="secondary" onClick={() => void play(response, interrupt())}>Listen to briefing</Button>}
    <Modal open={open} title={audioPilot ? "ATLAS Voice" : "ATLAS Commands"} description={localVoiceStatus} onClose={dismiss}>
      <div className="flex items-center gap-2" role="status" aria-live="polite">
        <AtlasSignal compact state={phase === "reading" ? "working" : phase === "error" ? "unavailable" : phase === "speaking" ? "available" : "ready"} />
        {status}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => void execute({ kind: "morning" })}>Read briefing</Button>
        <Button variant="secondary" onClick={() => void execute({ kind: "evening" })}>Evening review</Button>
        {audioPilot && <><Button variant="secondary" onClick={() => interrupt("Voice stopped.")}>Stop speaking</Button>
        <Button variant="secondary" aria-pressed={settings.muted} onClick={() => save({ ...settings, muted: !settings.muted })}>{settings.muted ? "Unmute" : "Mute"}</Button></>}
      </div>
      <form className="space-y-2" onSubmit={event => { event.preventDefault(); void execute(interpretEcho(command)); }}>
        <label className="block text-sm">Command
          <input className="lifeos-field mt-1 w-full" autoComplete="off" maxLength={180} value={command}
            onChange={event => setCommand(event.target.value)} placeholder="What should I do today?" />
        </label>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={!command.trim()}>Send</Button>
          {audioPilot && <Button type="button" variant="secondary" disabled={!settings.enabled || settings.muted || !settings.microphone || microphone !== "available"}
            onClick={() => usingMicrophone ? interrupt("Microphone closed.") : startMic()}>{usingMicrophone ? "Stop listening" : "Push to talk"}</Button>}
        </div>
      </form>
      {audioPilot && <p className="text-sm text-lifeos-text-secondary">
        {!settings.enabled || !settings.microphone ? "Enable the local microphone in Settings → ATLAS Voice to use push-to-talk." :
          microphone === "available" ? "Recognition stays on this device. It fills the command field for your review." : "Local recognition is unavailable for this language. Typed commands still work."}
      </p>}
      {audioPilot && settings.enabled && settings.microphone && microphone === "downloadable" && speech.canInstallLanguage() &&
        <div className="space-y-2"><p className="text-sm">The browser can download a language pack for on-device recognition. It asks before using your microphone.</p>
          <Button variant="secondary" onClick={() => void install()}>Request local language pack</Button></div>}
      {response && <section className="space-y-2 rounded-xl border border-lifeos-divider p-3" aria-label="ATLAS response">
        <p role="status" className="break-words text-sm">{response}</p>
        {audioPilot && <Button variant="secondary" disabled={!settings.enabled || settings.muted || !canSpeak} onClick={() => void play(response, interrupt())}>Listen to response</Button>}
      </section>}
      <Button variant="ghost" onClick={dismiss}>Close</Button>
    </Modal>
  </>;
}
