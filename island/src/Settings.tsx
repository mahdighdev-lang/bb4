// The Settings page (the gear in the open island): Silent, weather city, calendar, look, sounds, moods.
import { type FormEvent, useEffect, useState } from "react";
import type { EyesControl } from "./Eyes";
import type { HomeData } from "./homeData";
import { bridge, platform, shortcutLabel } from "./bridge";
import { platformText } from "./platform";
import { type GlassTint, type HideMode, type Look, setLook } from "./look";
import { MOODS, MOOD_LABELS } from "./mood";
import { DanceButton } from "./Music";
import { onSoundSettings, play, setSoundSettings, soundSettings } from "./sound";
import { type Speaking, speak } from "./voice";
import type { VoiceSettings } from "./voiceSettings";

function MoodPicker({ eyes }: { eyes: EyesControl }) {
  return (
    <div className="moods" role="group" aria-label="Try the eyes' moods">
      {MOODS.map(mood => (
        <button key={mood} className="mood" aria-pressed={eyes.mood === mood} onClick={() => eyes.show(mood, 4000, true)}>
          {MOOD_LABELS[mood]}
        </button>
      ))}
    </div>
  );
}

function useSoundSettings() {
  const [s, setS] = useState(soundSettings);
  useEffect(() => onSoundSettings(setS), []);
  return s;
}

/** One switch that makes BB quiet: no chirps, no voice (hello, goodbye, answers read aloud, the
 *  voice sample). Your other sound choices come back as they were when you switch it off. */
function SilentControls() {
  const s = useSoundSettings();
  return (
    <>
      <div className="row">
        <button className="mood" aria-pressed={s.silent} onClick={() => setSoundSettings({ silent: !s.silent })}>
          Silent
        </button>
      </div>
      <p className="note">
        {s.silent
          ? "BB is silent: no sounds and no voice. Answers and news still show, and the alarm still rings."
          : "BB chirps and talks as set below."}
      </p>
    </>
  );
}

function SoundControls() {
  const s = useSoundSettings();
  const off = !s.on || s.silent;
  return (
    <div className="row" role="group" aria-label="Sounds">
      <button className="mood" aria-pressed={s.on} disabled={s.silent} onClick={() => setSoundSettings({ on: !s.on })}>
        {s.on ? "Sounds on" : "Sounds off"}
      </button>
      <label className="volume">
        <span>Volume</span>
        <input
          type="range"
          min={0}
          max={100}
          value={Math.round(s.volume * 100)}
          disabled={off}
          onChange={e => setSoundSettings({ volume: Number(e.target.value) / 100 })}
          onPointerUp={() => play("tick")}
        />
      </label>
      <span className="preview-label">Hear:</span>
      <button className="mood" disabled={off} onClick={() => play("done")}>Work done</button>
      <button className="mood" disabled={off} onClick={() => play("attention")}>Needs you</button>
      <button className="mood" disabled={off} onClick={() => play("error")}>Error</button>
    </div>
  );
}

const TINTS: [GlassTint, string][] = [
  ["wallpaper", "Wallpaper"], ["app", "App behind"], ["accent", "Windows accent"], ["none", "Neutral"],
];

function LookControls({ look }: { look: Look }) {
  // macOS: BB4 can't read the wallpaper, so that choice isn't offered (a saved one shows as Neutral)
  const mac = platformText(platform()).system === "macOS";
  const tints = TINTS.filter(([tint]) => !(mac && tint === "wallpaper"))
    .map(([tint, label]): [GlassTint, string] => [tint, tint === "accent" ? platformText(platform()).accentLabel : label]);
  const pressed = (tint: GlassTint) => look.tint === tint || (mac && tint === "none" && look.tint === "wallpaper");
  return (
    <>
      <div className="row" role="group" aria-label="Look">
        <button className="mood" aria-pressed={look.look === "solid"} onClick={() => setLook({ look: "solid" })}>Solid</button>
        <button className="mood" aria-pressed={look.look === "glass"} onClick={() => setLook({ look: "glass" })}>Glass</button>
        {look.look === "glass" && (
          <>
            <span className="preview-label">Glass shows:</span>
            {tints.map(([tint, label]) => (
              <button key={tint} className="mood" aria-pressed={pressed(tint)} onClick={() => setLook({ tint })}>
                {label}
              </button>
            ))}
          </>
        )}
      </div>
      {look.look === "glass" && look.tint === "app" && (
        <p className="note">
          Takes a small picture of the app under the island when you switch apps and every 15 seconds,
          blurs it, and keeps it in memory only. Nothing is saved or sent.
          {mac && " On a Mac this needs Screen & System Audio Recording (System Settings → Privacy & Security)."}
        </p>
      )}
    </>
  );
}

const HIDES: [HideMode, string][] = [
  ["fullscreen", "Over full-screen apps"], ["maximized", "Also over maximized windows"], ["always", "Always"],
];

/** Start BB4 with Windows (on a Mac: at login): BB4 and the island come up at sign-in (no
 *  browser), and BB says hello. */
function StartWithWindows() {
  const words = platformText(platform());
  const [state, setState] = useState<{ available: boolean; on: boolean } | null>(null);
  useEffect(() => {
    void bridge().autostart().then(setState);
  }, []);
  if (!state) return null;
  if (!state.available) return <p className="note">{words.startMissing}</p>;
  return (
    <>
      <div className="row">
        <button className="mood" aria-pressed={state.on} onClick={() => void bridge().autostart(!state.on).then(setState)}>
          {words.startLabel}
        </button>
      </div>
      <p className="note">{words.startNote}</p>
    </>
  );
}

/** BB, the companion: whether it leaves the notch (src/companion). */
function CompanionControls({ look, onDance }: { look: Look; onDance?: () => void }) {
  return (
    <>
      <div className="row">
        <button className="mood" aria-pressed={look.companion} onClick={() => setLook({ companion: !look.companion })}>
          BB flies around when you're away
        </button>
        {onDance && look.companion && <DanceButton onDance={onDance} />}
      </div>
      <p className="note">
        {look.companion
          ? "After a while without the keyboard or mouse, BB leaves the notch and flies about; it dances to music, sleeps when you're away long, and carries Tray files. Any key or mouse move brings it home. Never over a full-screen app."
          : "BB stays in the notch."}
      </p>
    </>
  );
}

/** One switch for BB's hello at start and goodbye before the PC goes: out loud in a peek, or
 *  quietly, as a line on the pill while BB dances. */
function GreetControls({ look }: { look: Look }) {
  const quiet = look.greet === "line";
  return (
    <>
      <div className="row">
        <button className="mood" aria-pressed={quiet} onClick={() => setLook({ greet: quiet ? "peek" : "line" })}>
          Quiet hello and goodbye
        </button>
      </div>
      <p className="note">
        {quiet
          ? "BB says hello and goodbye as a line on the pill, where lyrics go, with a happy little dance: no voice, no sound."
          : "BB opens up a little and says hello and goodbye out loud."}
      </p>
    </>
  );
}

function HideControls({ look }: { look: Look }) {
  const keys = shortcutLabel(bridge().config().shortcut);
  return (
    <>
      <div className="row" role="group" aria-label="Hide the island">
        {HIDES.map(([hide, label]) => (
          <button key={hide} className="mood" aria-pressed={look.hide === hide} onClick={() => setLook({ hide })}>
            {label}
          </button>
        ))}
      </div>
      <p className="note">
        While hidden, <kbd>{keys}</kbd> brings the island down; press it again to open it. It slides away
        2 seconds after you leave it.
      </p>
    </>
  );
}

/** A one-field form that saves on Enter or Save, and says what went wrong. */
function Field({ label, initial, placeholder, help, onSave, secret }: {
  label: string;
  initial: string;
  placeholder: string;
  help: string;
  onSave: (value: string) => Promise<string | null>;
  secret?: boolean;
}) {
  const [value, setValue] = useState(initial);
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => setValue(initial), [initial]);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const error = await onSave(value.trim());
    setMessage(error ?? "Saved");
  };
  return (
    <form className="field" onSubmit={submit}>
      <label>
        <span>{label}</span>
        <input
          type={secret ? "password" : "text"}
          value={value}
          placeholder={placeholder}
          spellCheck={false}
          autoComplete="off"
          onChange={e => {
            setValue(e.target.value);
            setMessage(null);
          }}
        />
      </label>
      <button className="mood" type="submit">Save</button>
      <span className={`help${message && message !== "Saved" ? " error" : ""}`} role="status">{message ?? help}</span>
    </form>
  );
}

function VoiceControls({ voice }: { voice: VoiceSettings }) {
  const [sample, setSample] = useState<Speaking | null>(null);
  const { silent } = useSoundSettings();
  if (!voice.available) {
    return <p className="note">BB4 has no voice installed yet. See "A more natural voice" in BB4's README.</p>;
  }
  const hear = () => {
    sample?.stop();
    const s = speak("Hi! I'm BB4. This is how I sound.", voice.current ?? undefined);
    setSample(s);
    void s.done.then(() => setSample(cur => (cur === s ? null : cur)));
  };
  return (
    <>
      <div className="row" role="group" aria-label="BB4's voice">
        {voice.voices.map(v => (
          <button key={v.id} className="mood" aria-pressed={voice.current === v.id} onClick={() => voice.choose(v.id)}>
            {v.label}
          </button>
        ))}
      </div>
      <div className="row" style={{ marginTop: 8 }}>
        <button className="mood" disabled={silent} onClick={hear}>{sample ? "Playing…" : "Play a sample"}</button>
        <button className="mood" aria-pressed={voice.readAloud} onClick={() => voice.setReadAloud(!voice.readAloud)}>
          Read every answer aloud
        </button>
      </div>
      <p className="note">
        The same voice as in BB4. Talking with BB4 (the wave button on Chat) always answers out loud
        {voice.listening ? "." : "; it also needs BB4's speech recognition, which isn't set up yet."}
      </p>
    </>
  );
}

export function SettingsPage({ home, look, eyes, voice, onDance }: {
  home: HomeData;
  look: Look;
  eyes: EyesControl;
  voice: VoiceSettings;
  onDance?: () => void; // "Dance, BB!"
}) {
  const s = home.settings;
  return (
    <div className="settings">
      <h1>Settings</h1>
      <SilentControls />
      <h2>Home</h2>
      <Field
        label="Weather city"
        initial={s?.weather_city ?? ""}
        placeholder="e.g. Tehran (empty: no weather)"
        help="Sent to open-meteo.com to find it, then only its coordinates."
        onSave={city => home.save({ weather_city: city })}
      />
      <Field
        label="Calendar address"
        initial=""
        secret
        placeholder={s?.calendar_set ? `Set (${s.calendar_host}). Paste a new one, or save empty to remove` : "Your calendar's secret iCal address"}
        help={
          s?.calendar_set
            ? `Reading your events from ${s.calendar_host}. The address stays on this PC.`
            : "Google: Settings → your calendar → Secret address in iCal format. Stays on this PC."
        }
        onSave={url => home.save({ calendar_url: url })}
      />
      <h2>Look</h2>
      <LookControls look={look} />
      <h2>Hide the island</h2>
      <HideControls look={look} />
      <h2>Starting</h2>
      <StartWithWindows />
      <GreetControls look={look} />
      <h2>BB</h2>
      <CompanionControls look={look} onDance={onDance} />
      <h2>BB4's voice</h2>
      <VoiceControls voice={voice} />
      <h2>Sounds</h2>
      <SoundControls />
      <h2>Moods</h2>
      <MoodPicker eyes={eyes} />
    </div>
  );
}
