// The Music page and the little cover on the pill.
import { type KeyboardEvent, type MouseEvent, useEffect, useState } from "react";
import { LyricsPanel } from "./Lyrics";
import { type Media, type MediaState, formatTime, positionAt } from "./media";

/** Re-renders every half second while `on` (to move the progress bar). */
function useTicking(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [on]);
  return on ? Date.now() : now;
}

export function Cover({ media, size }: { media: Media; size: number }) {
  const style = { width: size, height: size, borderRadius: Math.max(5, size * 0.16) };
  // A cover the browser can't draw (some apps hand over odd artwork) shows the empty cover
  // instead of a broken image; a new cover gets its own try.
  const [broken, setBroken] = useState<string | null>(null);
  if (media.cover && media.cover !== broken) {
    const cover = media.cover;
    return (
      <img className="cover" src={cover} alt={media.state ? `Cover of ${media.state.title}` : ""} style={style}
        onError={() => setBroken(cover)} />
    );
  }
  return (
    <span className="cover empty" style={style} aria-hidden="true">
      <svg viewBox="0 0 24 24" width={size * 0.42} height={size * 0.42} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
        <path d="M9 18V6l10-2v12" />
        <circle cx="6.5" cy="18" r="2.5" />
        <circle cx="16.5" cy="16" r="2.5" />
      </svg>
    </span>
  );
}

const SEEK_STEP = 5000;

function Progress({ state, onSeek }: { state: MediaState; onSeek: (ms: number) => void }) {
  const now = useTicking(state.playing);
  const position = positionAt(state, now);
  const duration = state.duration_ms;
  if (position == null || !duration) return null;
  const share = Math.min(1, position / duration);

  const seekTo = (ms: number) => onSeek(Math.max(0, Math.min(duration, ms)));
  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    if (box.width > 0) seekTo(((e.clientX - box.left) / box.width) * duration);
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowRight") seekTo(position + SEEK_STEP);
    else if (e.key === "ArrowLeft") seekTo(position - SEEK_STEP);
    else return;
    e.preventDefault();
  };

  return (
    <div className="progress">
      <div
        className="track-bar"
        role="slider"
        tabIndex={0}
        aria-label="Position in the song"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration / 1000)}
        aria-valuenow={Math.round(position / 1000)}
        aria-valuetext={`${formatTime(position)} of ${formatTime(duration)}`}
        onClick={onClick}
        onKeyDown={onKey}
      >
        <span className="fill" style={{ width: `${share * 100}%` }} />
        <span className="knob" style={{ left: `${share * 100}%` }} />
      </div>
      <div className="times">
        <span>{formatTime(position)}</span>
        <span>{formatTime(duration)}</span>
      </div>
    </div>
  );
}

const icon = (d: string, fill = false) => (
  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"
    fill={fill ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
);

/** "Dance, BB!": BB comes out and dances for 10 s, or, with nothing playing, asks for music. */
export function DanceButton({ onDance }: { onDance: () => void }) {
  return (
    <button className="dance-bb" onClick={onDance} title="BB dances for 10 seconds (it needs music)">
      <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <path d="M9 18V6l10-2v12" /><circle cx="6.5" cy="18" r="2.5" /><circle cx="16.5" cy="16" r="2.5" />
      </svg>
      Dance, BB!
    </button>
  );
}

export function MusicPage({ media, onDance }: { media: Media; onDance?: () => void }) {
  const s = media.state;
  if (!s) {
    return (
      <div className="music empty-music">
        <h1>Music</h1>
        <p>{media.note
          ? `Nothing is playing in Spotify or Music. ${media.note}`
          : "Nothing is playing. Start a song in Spotify, YouTube or any player, and it shows up here."}</p>
        {onDance && <DanceButton onDance={onDance} />}
      </div>
    );
  }
  return (
    <div className="music">
      <Cover media={media} size={150} />
      <div className="track">
        <span className="from">{s.app_name}</span>
        <h1 className="song" title={s.title}>{s.title || "Unknown title"}</h1>
        <p className="artist" title={s.artist}>{s.artist}</p>
        <LyricsPanel media={media} />
        <Progress state={s} onSeek={ms => media.control("seek", ms)} />
        <div className="controls">
          <button aria-label="Previous" onClick={() => media.control("previous")}>
            {icon("M6 5v14M19 5 9 12l10 7z", true)}
          </button>
          <button className="play" aria-label={s.playing ? "Pause" : "Play"} onClick={() => media.control("toggle")}>
            {s.playing ? icon("M7 5h3v14H7zM14 5h3v14h-3z", true) : icon("M8 5v14l11-7z", true)}
          </button>
          <button aria-label="Next" onClick={() => media.control("next")}>
            {icon("M18 5v14M5 5l10 7-10 7z", true)}
          </button>
          {onDance && <DanceButton onDance={onDance} />}
        </div>
      </div>
    </div>
  );
}
