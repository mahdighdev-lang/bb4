// The Settings page (the gear in the open island): weather city, calendar, look, sounds, moods.
import { type FormEvent, useEffect, useState } from "react";
import type { EyesControl } from "./Eyes";
import type { HomeData } from "./homeData";
import { bridge, shortcutLabel } from "./bridge";
import { type GlassTint, type HideMode, type Look, setLook } from "./look";
import { MOODS, MOOD_LABELS } from "./mood";
import { onSoundSettings, play, setSoundSettings, soundSettings } from "./sound";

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

function SoundControls() {
  const [s, setS] = useState(soundSettings);
  useEffect(() => onSoundSettings(setS), []);
  return (
    <div className="row" role="group" aria-label="Sounds">
      <button className="mood" aria-pressed={s.on} onClick={() => setSoundSettings({ on: !s.on })}>
        {s.on ? "Sounds on" : "Sounds off"}
      </button>
      <label className="volume">
        <span>Volume</span>
        <input
          type="range"
          min={0}
          max={100}
          value={Math.round(s.volume * 100)}
          disabled={!s.on}
          onChange={e => setSoundSettings({ volume: Number(e.target.value) / 100 })}
          onPointerUp={() => play("tick")}
        />
      </label>
      <span className="preview-label">Hear:</span>
      <button className="mood" disabled={!s.on} onClick={() => play("done")}>Work done</button>
      <button className="mood" disabled={!s.on} onClick={() => play("attention")}>Needs you</button>
      <button className="mood" disabled={!s.on} onClick={() => play("error")}>Error</button>
    </div>
  );
}

const TINTS: [GlassTint, string][] = [
  ["wallpaper", "Wallpaper"], ["app", "App behind"], ["accent", "Windows accent"], ["none", "Neutral"],
];

function LookControls({ look }: { look: Look }) {
  return (
    <>
      <div className="row" role="group" aria-label="Look">
        <button className="mood" aria-pressed={look.look === "solid"} onClick={() => setLook({ look: "solid" })}>Solid</button>
        <button className="mood" aria-pressed={look.look === "glass"} onClick={() => setLook({ look: "glass" })}>Glass</button>
        {look.look === "glass" && (
          <>
            <span className="preview-label">Glass shows:</span>
            {TINTS.map(([tint, label]) => (
              <button key={tint} className="mood" aria-pressed={look.tint === tint} onClick={() => setLook({ tint })}>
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
        </p>
      )}
    </>
  );
}

const HIDES: [HideMode, string][] = [
  ["fullscreen", "Over full-screen apps"], ["maximized", "Also over maximized windows"], ["always", "Always"],
];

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

export function SettingsPage({ home, look, eyes }: { home: HomeData; look: Look; eyes: EyesControl }) {
  const s = home.settings;
  return (
    <div className="settings">
      <h1>Settings</h1>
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
            : "Google: Settings â†’ your calendar â†’ Secret address in iCal format. Stays on this PC."
        }
        onSave={url => home.save({ calendar_url: url })}
      />
      <h2>Look</h2>
      <LookControls look={look} />
      <h2>Hide the island</h2>
      <HideControls look={look} />
      <h2>Sounds</h2>
      <SoundControls />
      <h2>Moods</h2>
      <MoodPicker eyes={eyes} />
    </div>
  );
}
