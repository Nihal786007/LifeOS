import { useState } from "react";
import Button from "../../components/ui/Button";
import Card from "../../components/ui/Card";
import type { EchoPreferences } from "./echoPreferences";
import type { LocalVoice } from "./speech";

const toggles = [
  ["enabled", "Enable ATLAS Voice"], ["microphone", "Enable on-device push-to-talk"],
  ["morning", "Morning briefing"], ["evening", "Evening review"], ["focus", "Focus announcements"],
  ["privacy", "Only speak when I ask"], ["quiet", "Quiet hours"],
] as const;

export function EchoStudio({ settings, voices, save, status, test, stop, briefing, response, listen }: {
  settings: EchoPreferences; voices: LocalVoice[]; save(settings: EchoPreferences): void;
  status: string; response: string; test(): void; stop(): void; briefing(): void; listen(): void;
}) {
  const [draft, setDraft] = useState(settings);
  const matching = voices.filter(voice => voice.language.toLowerCase().split("-")[0] === draft.language.toLowerCase().split("-")[0]);
  const canSpeak = voices.some(voice => (!settings.voice || voice.id === settings.voice) &&
    voice.language.toLowerCase().split("-")[0] === settings.language.toLowerCase().split("-")[0]);
  const playbackDisabled = !settings.enabled || settings.muted || !canSpeak;
  return <Card className="space-y-4">
    <h2 id="personal-voice" className="text-xl font-bold">ATLAS Voice</h2>
    <p className="text-sm text-lifeos-text-secondary">Voice uses on-device capabilities. Briefings can be read silently. Device voice settings stay outside workspace backups.</p>
    {!canSpeak && <p className="text-sm text-lifeos-text-secondary">This browser reports no usable on-device voice for your saved settings. You can still read briefings and type commands.</p>}
    <form className="space-y-4" onSubmit={event => { event.preventDefault(); save(draft); }}>
      <div className="grid gap-3 sm:grid-cols-2">
        {toggles.map(([key, label]) => <label className="flex items-center gap-2" key={key}>
          <input type="checkbox" checked={draft[key]} onChange={event => setDraft({ ...draft, [key]: event.target.checked })} />
          {label}
        </label>)}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">Language
          <select className="lifeos-field mt-1 w-full" value={draft.language} onChange={event => setDraft({ ...draft, language: event.target.value, voice: "" })}>
            {[["en-US", "English (US)"], ["en-GB", "English (UK)"], ["en-IN", "English (India)"], ["en-AU", "English (Australia)"]].map(([locale, label]) =>
              <option key={locale} value={locale}>{label}</option>)}
          </select>
        </label>
        <label className="block min-w-0 text-sm">Local voice
          <select className="lifeos-field mt-1 w-full" value={draft.voice} onChange={event => setDraft({ ...draft, voice: event.target.value })}>
            <option value="">Use a matching local voice</option>
            {draft.voice && !matching.some(voice => voice.id === draft.voice) && <option value={draft.voice}>Saved voice unavailable</option>}
            {matching.map(voice => <option key={voice.id} value={voice.id}>{voice.name} · {voice.language}</option>)}
          </select>
        </label>
        <label className="block text-sm">Form of address (optional)
          <input className="lifeos-field mt-1 w-full" maxLength={32} autoComplete="off" value={draft.address}
            onChange={event => setDraft({ ...draft, address: event.target.value })} />
        </label>
        <label className="block text-sm">Speaking speed
          <input className="mt-2 block w-full" type="range" min=".6" max="1.6" step=".1" value={draft.rate}
            onChange={event => setDraft({ ...draft, rate: event.target.valueAsNumber })} />
        </label>
        <label className="block text-sm">Volume
          <input className="mt-2 block w-full" type="range" min="0" max="1" step=".05" value={draft.volume}
            onChange={event => setDraft({ ...draft, volume: event.target.valueAsNumber })} />
        </label>
      </div>
      {draft.quiet && <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">Quiet hours start<input type="time" required className="lifeos-field mt-1 w-full" value={draft.quietFrom}
          onChange={event => setDraft({ ...draft, quietFrom: event.target.value })} /></label>
        <label className="block text-sm">Quiet hours end<input type="time" required className="lifeos-field mt-1 w-full" value={draft.quietUntil}
          onChange={event => setDraft({ ...draft, quietUntil: event.target.value })} /></label>
      </div>}
      <Button type="submit">Save voice settings</Button>
    </form>
    <div className="flex flex-wrap gap-2">
      <Button variant="secondary" disabled={playbackDisabled} onClick={test}>Test voice</Button>
      <Button variant="secondary" onClick={briefing}>Replay briefing</Button>
      <Button variant="secondary" aria-pressed={settings.muted}
        onClick={() => save({ ...settings, muted: !settings.muted })}>{settings.muted ? "Unmute voice" : "Mute voice"}</Button>
      <Button variant="ghost" onClick={stop}>Stop speaking</Button>
    </div>
    <p className="text-sm" role="status">{status}</p>
    {response && <section aria-label="ATLAS response" className="space-y-2">
      <p role="status" className="text-sm text-lifeos-text-secondary">{response}</p>
      <Button variant="secondary" disabled={playbackDisabled} onClick={listen}>Listen to response</Button>
    </section>}
  </Card>;
}
