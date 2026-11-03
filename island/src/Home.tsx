// The Home page: the time and weather, what's playing, this PC, and your next events.
import type { CSSProperties, ReactNode } from "react";
import { type HomeData, dayLabel, percent, timeLabel } from "./homeData";
import { WeatherArt, skyGlow } from "./WeatherArt";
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

export function HomePage({ home, media, now, onMusic, onSettings }: {
  home: HomeData;
  media: Media;
  now: Date;
  onMusic: () => void;
  onSettings: () => void;
}) {
  const w = home.weather?.weather;
  const song = media.state;
  const sys = home.system;
  const events = home.events?.enabled ? home.events.events : null;

  return (
    <div className="home">
      <div className="cards">
        <section
          className="card clock-card"
          aria-label="Time and weather"
          style={w ? ({ "--sky": skyGlow(w.icon, w.is_day) } as CSSProperties) : undefined}
        >
          <div className="big-time">{now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</div>
          <div className="muted">{now.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" })}</div>
          {w ? (
            <div className="weather">
              <WeatherArt icon={w.icon} day={w.is_day} size={46} />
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
