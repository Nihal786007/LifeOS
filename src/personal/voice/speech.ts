export interface LocalVoice {
  readonly id: string;
  readonly name: string;
  readonly language: string;
}
export type PlaybackStatus = "ended" | "blocked" | "unavailable" | "cancelled" | "error";
export type RecognitionAvailability = "available" | "downloadable" | "downloading" | "unavailable";
export type RecognitionCallbacks = { listening(): void; result(text: string): void; end(): void; error(reason: "permission" | "failed"): void };
export interface EchoSpeech {
  voices(): LocalVoice[];
  watchVoices(listener: () => void): () => void;
  speak(text: string, options: { voice: string; language: string; rate: number; volume: number }, onStart: () => void): Promise<PlaybackStatus>;
  stop(): void;
  recognition(language: string): Promise<RecognitionAvailability>;
  canInstallLanguage(): boolean;
  installLanguage(language: string): Promise<boolean>;
  listen(language: string, callbacks: RecognitionCallbacks): boolean;
  stopListening(): void;
}

interface LocalRecognizer {
  processLocally: boolean;
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onresult: ((event: { results: ArrayLike<{ isFinal: boolean; 0?: { transcript: string } }> }) => void) | null;
  start(): void;
  abort(): void;
}
type LocalOptions = { langs: string[]; processLocally: true; quality: "command" };
type Recognizer = {
  new(): LocalRecognizer;
  prototype: LocalRecognizer;
  available?(options: LocalOptions): Promise<RecognitionAvailability>;
  install?(options: LocalOptions): Promise<boolean>;
};
type NativeSpeechWindow = Partial<Pick<Window, "speechSynthesis">> & {
  SpeechSynthesisUtterance?: typeof SpeechSynthesisUtterance;
  SpeechRecognition?: Recognizer;
  webkitSpeechRecognition?: Recognizer;
};
const optionsFor = (language: string): LocalOptions => ({ langs: [language], processLocally: true, quality: "command" });

export function browserEchoSpeech(host: NativeSpeechWindow): EchoSpeech {
  const engine = host.speechSynthesis;
  const Utterance = host.SpeechSynthesisUtterance;
  const localVoices = () => {
    try { return engine && Utterance ? engine.getVoices().filter(voice => voice.localService === true) : []; }
    catch { return []; }
  };
  const recognizer = [host.SpeechRecognition, host.webkitSpeechRecognition].find(candidate =>
    candidate && typeof candidate.available === "function" && "processLocally" in candidate.prototype);
  let playback: ((status: PlaybackStatus) => void) | undefined;
  let microphone: LocalRecognizer | undefined;
  let listeningTimeout: ReturnType<typeof setTimeout> | undefined;
  let verifiedLanguage: string | undefined;
  let capabilitySequence = 0;
  const stop = () => {
    if (!playback) return;
    playback("cancelled");
    engine?.cancel();
  };
  const stopListening = () => {
    if (!microphone) return;
    const active = microphone;
    microphone = undefined;
    clearTimeout(listeningTimeout);
    active.onend = active.onstart = active.onerror = active.onresult = null;
    active.abort();
  };
  return {
    voices: () => localVoices().map(voice => ({ id: voice.voiceURI, name: voice.name, language: voice.lang })),
    watchVoices(listener) {
      engine?.addEventListener("voiceschanged", listener);
      return () => engine?.removeEventListener("voiceschanged", listener);
    },
    async speak(text, settings, onStart) {
      stop();
      const candidates = localVoices();
      const language = settings.language.toLowerCase();
      const matches = (voice: SpeechSynthesisVoice) =>
        voice.lang.toLowerCase().split("-")[0] === language.split("-")[0];
      const voice = settings.voice ? candidates.find(item => item.voiceURI === settings.voice && matches(item)) :
        candidates.find(item => item.lang.toLowerCase() === language) ?? candidates.find(matches);
      if (!Utterance || !voice || !engine) return "unavailable";
      if (!text.trim() || text.length > 1600 || engine.speaking || engine.pending) return "blocked";
      return new Promise<PlaybackStatus>(resolve => {
        const utterance = new Utterance(text);
        utterance.voice = voice;
        if (utterance.voice?.localService !== true || utterance.voice.voiceURI !== voice.voiceURI) {
          resolve("unavailable");
          return;
        }
        utterance.lang = voice.lang;
        utterance.rate = settings.rate;
        utterance.volume = settings.volume;
        let timer: ReturnType<typeof setTimeout>;
        const finish = (status: PlaybackStatus) => {
          if (playback !== finish) return;
          clearTimeout(timer);
          playback = undefined;
          utterance.onstart = utterance.onend = utterance.onerror = null;
          resolve(status);
        };
        playback = finish;
        const expire = () => { if (playback === finish) { finish("blocked"); engine.cancel(); } };
        timer = setTimeout(expire, 3500);
        utterance.onstart = () => {
          if (playback !== finish) return;
          clearTimeout(timer);
          timer = setTimeout(expire, 90000);
          onStart();
        };
        utterance.onend = () => finish("ended");
        utterance.onerror = event => finish(event.error === "not-allowed" ? "blocked" : "error");
        try { engine.speak(utterance); }
        catch { finish("error"); }
      });
    },
    stop,
    async recognition(language) {
      const ticket = ++capabilitySequence;
      verifiedLanguage = undefined;
      if (!recognizer?.available) return "unavailable";
      try {
        const status = await recognizer.available(optionsFor(language));
        if (ticket !== capabilitySequence) return "unavailable";
        if (status === "available") verifiedLanguage = language;
        return status === "available" || status === "downloadable" || status === "downloading" ? status : "unavailable";
      } catch { return "unavailable"; }
    },
    canInstallLanguage: () => typeof recognizer?.install === "function",
    async installLanguage(language) {
      verifiedLanguage = undefined;
      try { return await recognizer?.install?.(optionsFor(language)) === true; }
      catch { return false; }
    },
    listen(language, callbacks) {
      if (!recognizer || verifiedLanguage !== language || microphone) return false;
      try {
        const active = new recognizer();
        active.processLocally = true;
        if (active.processLocally !== true) return false;
        active.lang = language;
        active.continuous = false;
        active.interimResults = false;
        active.maxAlternatives = 1;
        microphone = active;
        active.onstart = () => { if (microphone === active) callbacks.listening(); };
        active.onresult = event => {
          if (microphone !== active) return;
          const text = Array.from(event.results).find(result => result.isFinal)?.[0]?.transcript;
          if (text) { stopListening(); callbacks.result(text.slice(0, 180)); }
        };
        active.onerror = event => {
          if (microphone !== active) return;
          stopListening();
          callbacks.error(event.error === "not-allowed" || event.error === "service-not-allowed" ? "permission" : "failed");
        };
        active.onend = () => {
          if (microphone !== active) return;
          microphone = undefined;
          clearTimeout(listeningTimeout);
          callbacks.end();
        };
        listeningTimeout = setTimeout(() => { stopListening(); callbacks.end(); }, 15000);
        active.start();
        return true;
      } catch { stopListening(); return false; }
    },
    stopListening,
  };
}
