// The Home page: the time and weather, what's playing, this PC, and your next events.
import { type CSSProperties, type ReactNode, useEffect, useState } from "react";
import type { PowerAction } from "./bridge";
import { POWER_LABELS } from "./greetings";
import { type HomeData, type Weather, dayLabel, percent, timeLabel } from "./homeData";
import { WeatherScene, skyGlow } from "./WeatherArt";
import type { Media } from "./media";
import { Cover } from "./Music";

const line = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;
const icon = (children: ReactNode, size = 18) => (
  <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" {...line}>{children}</svg>
);

function Bar({ share, label }: { share: number | null | undefined; label: string }) {
  return (
    <div className="meter" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100}
      aria-valuenow={share == null ? undefined : Math.round(share * 100)}>
      <span className="meter-label">{label}</span>
      <span className="meter-track"><span className="meter-fill" style={{ width: `${(share ?? 0) * 100}%` }} /></span>
      <span className="meter-value">{percent(share)}</span>
    </div>
  );
}

// The small outline icon on the weather line (kept as it was).
const sun = <><circle cx="12" cy="12" r="4" /><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4" /></>;
const moon = <path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z" />;
const cloud = <path d="M7 18h10a4 4 0 0 0 .6-7.96A6 6 0 0 0 6.1 11 3.5 3.5 0 0 0 7 18z" />;

function WeatherIcon({ w }: { w: Weather }) {
  switch (w.icon) {
    case "clear": return icon(w.is_day ? sun : moon, 30);
    case "partly": return icon(<><path d="M9 4.5A4 4 0 0 1 15.5 8" />{cloud}</>, 30);
    case "rain": return icon(<>{cloud}<path d="M9 21l1-2M13 21l1-2" /></>, 30);
    case "snow": return icon(<>{cloud}<path d="M9 21h.01M13 21h.01M11 20h.01" /></>, 30);
    case "storm": return icon(<>{cloud}<path d="m12 14-2 4h3l-2 4" /></>, 30);
    case "fog": return icon(<path d="M4 10h16M6 14h12M8 18h8" />, 30);
    default: return icon(cloud, 30);
  }
}

const POWER_ICONS: Record<PowerAction, ReactNode> = {
  sleep: <path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z" />,
  hibernate: <><path d="M12 3v3M12 18v3M4.2 7.5l2.6 1.5M17.2 15l2.6 1.5M4.2 16.5 6.8 15M17.2 9l2.6-1.5" /><circle cx="12" cy="12" r="2.5" /></>,
  restart: <path d="M4 12a8 8 0 1 0 2.3-5.6M4 4v4h4" />,
  shutdown: <><path d="M12 3v8" /><path d="M6.3 7.3a8 8 0 1 0 11.4 0" /></>,
};

/** The power choices: each needs a second tap, so a slip never shuts the PC down. */
function PowerMenu({ onPower }: { onPower: (a: PowerAction) => void }) {
  const [armed, setArmed] = useState<PowerAction | null>(null);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(null), 3000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <div className="power-menu" role="group" aria-label="Power">
      {(Object.keys(POWER_LABELS) as PowerAction[]).map(a => (
        <button
          key={a}
          className={`power-choice${armed === a ? " armed" : ""}`}
          onClick={() => (armed === a ? onPower(a) : setArmed(a))}
        >
          {icon(POWER_ICONS[a], 18)}
          <span>{armed === a ? "Tap again" : POWER_LABELS[a]}</span>
        </button>
      ))}
    </div>
  );
}

export function HomePage({ home, media, now, onMusic, onSettings, onPower }: {
  home: HomeData;
  media: Media;
  now: Date;
  onMusic: () => void;
  onSettings: () => void;
  onPower: (action: PowerAction) => void;
}) {
  const w = home.weather?.weather;
  const song = media.state;
  const sys = home.system;
  const events = home.events?.enabled ? home.events.events : null;
  const [power, setPower] = useState(false);

  return (
    <div className="home">
      <div className="cards">
        <section
          className="card clock-card"
          aria-label="Time and weather"
          style={w ? ({ "--sky": skyGlow(w.icon, w.is_day) } as CSSProperties) : undefined}
        >
          <button
            className="power-button"
            aria-label="Power options"
            aria-expanded={power}
            title="Sleep, hibernate, restart or shut down"
            onClick={() => setPower(p => !p)}
          >
            {icon(POWER_ICONS.shutdown, 16)}
          </button>
          <div className="big-time">{now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</div>
          <div className="muted">{now.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" })}</div>
          <div className="clock-scene">
            {power ? (
              <PowerMenu onPower={onPower} />
            ) : w ? (
              <WeatherScene icon={w.icon} day={w.is_day} />
            ) : null}
          </div>
          {w ? (
            <div className="weather">
              <WeatherIcon w={w} />
              <div>
                <div><b>{Math.round(w.temperature)}°</b> {w.summary}</div>
                <div className="muted small">
                  {w.place}{w.high != null && w.low != null ? ` · ${Math.round(w.high)}° / ${Math.round(w.low)}°` : ""}
                </div>
              </div>
            </div>
          ) : home.weather?.enabled ? (
            <div className="muted small weather">{home.weather.error ?? "Looking up the weather…"}</div>
          ) : (
            <button className="link weather" onClick={onSettings}>Add your city for the weather</button>
          )}
        </section>

        <section className="card music-card" aria-label="Music">
          {song ? (
            <>
              <button className="music-open" onClick={onMusic} aria-label={`Open Music: ${song.title}`}>
                <Cover media={media} size={52} />
                <span className="music-text">
                  <span className="title-line">{song.title || "Unknown title"}</span>
                  <span className="muted small">{song.artist || song.app_name}</span>
                </span>
              </button>
              <button className="round-play" aria-label={song.playing ? "Pause" : "Play"} onClick={() => media.control("toggle")}>
                {song.playing
                  ? icon(<path d="M7 5h3v14H7zM14 5h3v14h-3z" fill="currentColor" />, 18)
                  : icon(<path d="M8 5v14l11-7z" fill="currentColor" />, 18)}
              </button>
            </>
          ) : (
            <>
              <Cover media={media} size={52} />
              <div className="muted small">Nothing is playing</div>
            </>
          )}
        </section>

        <section className="card pc-card" aria-label="This PC">
          {home.battery && (
            <div className="pc-line">
              {icon(<><rect x="3" y="7" width="16" height="10" rx="2" /><path d="M21 11v2" /></>)}
              <span>{percent(home.battery.level)}{home.battery.charging ? " · charging" : ""}</span>
            </div>
          )}
          <Bar share={home.usage?.cpu} label="CPU" />
          <Bar share={home.usage?.memory} label="Memory" />
          <div className="pc-line">
            {icon(<><path d="M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0" /><circle cx="12" cy="19.5" r=".8" fill="currentColor" /></>)}
            <span className="ellipsis">
              {sys?.wifi == null ? "No Wi-Fi" : sys.wifi.connected ? `${sys.wifi.name} · ${sys.wifi.signal ?? "?"}%` : "Wi-Fi not connected"}
            </span>
          </div>
          <div className="pc-line">
            {icon(<path d="m7 7 10 10-5 5V2l5 5L7 17" />)}
            <span>{sys?.bluetooth == null ? "Bluetooth: unknown" : sys.bluetooth ? "Bluetooth on" : "Bluetooth off"}</span>
          </div>
        </section>
      </div>

      {events && (
        <section className="events" aria-label="Next events">
          {events.length === 0 ? (
            <span className="muted small">{home.events?.error ?? "Nothing in your calendar this week."}</span>
          ) : (
            events.map(e => (
              <div className="event" key={e.start + e.title}>
                <span className="when">{dayLabel(new Date(e.start), now)} · {timeLabel(e)}</span>
                <span className="what ellipsis">{e.title}{e.location ? <span className="muted"> · {e.location}</span> : null}</span>
              </div>
            ))
          )}
        </section>
      )}
    </div>
  );
}
