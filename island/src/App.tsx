import { type CSSProperties, useEffect, useReducer, useRef, useState } from "react";
import { type AudioLevels, useAudioLevels } from "./audio";
import { bridge } from "./bridge";
import { Equalizer } from "./Equalizer";
import { type EyesControl, Eyes, useEyes } from "./Eyes";
import { MOODS, MOOD_LABELS } from "./mood";
import { type GlassTint, setLook, useGlass, useLook } from "./look";
import { shapeFor, useMorph } from "./morph";
import { onSoundSettings, play, setSoundSettings, soundForTransition, soundSettings } from "./sound";
import { PillLyric } from "./Lyrics";
import { type Media, syncedLines, useMedia } from "./media";
import { Cover, MusicPage } from "./Music";
import { type IslandState, TABS, initialState, reduce, shouldAutoHide } from "./state";
import { TAB_INFO } from "./tabs";
import { css, useCoverColor } from "./tint";

function useClock(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    // wake just after each new minute starts
    const schedule = (d: Date) => {
      timer = setTimeout(tick, 60_000 - (d.getSeconds() * 1000 + d.getMilliseconds()) + 50);
    };
    const tick = () => {
      const d = new Date();
      setNow(d);
      schedule(d);
    };
    schedule(new Date());
    return () => clearTimeout(timer);
  }, []);
  return now;
}

const time = (d: Date) => d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const date = (d: Date) => d.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });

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
    <div className="sounds" role="group" aria-label="Sounds">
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

const TINTS: [GlassTint, string][] = [["wallpaper", "Wallpaper"], ["accent", "Windows accent"], ["none", "Neutral"]];

function LookControls({ look }: { look: ReturnType<typeof useLook> }) {
  return (
    <div className="sounds" role="group" aria-label="Look">
      <span className="preview-label first">Look:</span>
      <button className="mood" aria-pressed={look.look === "solid"} onClick={() => setLook({ look: "solid" })}>Solid</button>
      <button className="mood" aria-pressed={look.look === "glass"} onClick={() => setLook({ look: "glass" })}>Glass</button>
      {look.look === "glass" && (
        <>
          <span className="preview-label">Tint:</span>
          {TINTS.map(([tint, label]) => (
            <button key={tint} className="mood" aria-pressed={look.tint === tint} onClick={() => setLook({ tint })}>
              {label}
            </button>
          ))}
        </>
      )}
    </div>
  );
}

function Content({ state, now, eyes, audio, media, look, onOpen, onTab, onClose }: {
  state: IslandState;
  now: Date;
  eyes: EyesControl;
  audio: AudioLevels;
  media: Media;
  look: ReturnType<typeof useLook>;
  onOpen: () => void;
  onTab: (tab: IslandState["tab"]) => void;
  onClose: () => void;
}) {
  const song = media.state;
  const singing = Boolean(song?.playing && syncedLines(media)); // a line of lyrics on the pill
  const shape = shapeFor(state.mode, singing);
  // Laid out at the mode's final size, so nothing reflows while the shape springs around it.
  const style = { width: shape.width, height: shape.height };

  if (state.mode === "expanded") {
    const info = TAB_INFO[state.tab];
    return (
      <div className="content expanded" style={style}>
        <div className="header">
          <Eyes control={eyes} />
          <div className="tabs" role="tablist" aria-label="Island pages">
            {TABS.map(tab => (
              <button
                key={tab}
                role="tab"
                id={`tab-${tab}`}
                aria-selected={tab === state.tab}
                aria-controls="island-panel"
                title={TAB_INFO[tab].label}
                className="tab"
                onClick={() => onTab(tab)}
              >
                {TAB_INFO[tab].icon}
                <span className="tab-label">{TAB_INFO[tab].label}</span>
              </button>
            ))}
          </div>
          {audio.playing && <Equalizer meter={audio.meter} />}
          <button className="close" aria-label="Close the island" title="Close (Esc)" onClick={onClose}>
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
        <section id="island-panel" role="tabpanel" aria-labelledby={`tab-${state.tab}`} className="panel" key={state.tab}>
          {state.tab === "music" ? (
            <MusicPage media={media} />
          ) : (
            <>
              <h1>{info.label}</h1>
              <p>{info.blurb}</p>
              <p className="soon">Coming in part {info.part} of the island plan.</p>
              {state.tab === "home" && (
                <>
                  <MoodPicker eyes={eyes} />
                  <SoundControls />
                  <LookControls look={look} />
                </>
              )}
            </>
          )}
        </section>
      </div>
    );
  }

  return (
    <button
      className={`content ${state.mode}`}
      style={style}
      onClick={onOpen}
      aria-label="Open BB4 Island"
      aria-expanded={false}
      tabIndex={state.mode === "hidden" ? -1 : 0}
    >
      <Eyes control={eyes} size={state.mode === "peek" ? "m" : "s"} />
      {state.mode === "peek" && song ? (
        <>
          <Cover media={media} size={40} />
          <span className="peek-text song-text">
            <span className="title">{song.title || "Unknown title"}</span>
            <span className="sub">{song.artist || song.app_name}</span>
          </span>
          {audio.playing ? <Equalizer meter={audio.meter} size="m" /> : <span className="time">{time(now)}</span>}
        </>
      ) : state.mode === "peek" ? (
        <>
          <span className="peek-text">
            <span className="title">BB4</span>
            <span className="sub">Click to open</span>
          </span>
          {audio.playing && <Equalizer meter={audio.meter} size="m" />}
          <span className="peek-time">
            <span className="time">{time(now)}</span>
            <span className="sub">{date(now)}</span>
          </span>
        </>
      ) : (
        <>
          {singing && <PillLyric media={media} />}
          <span className="pill-end">
            {song?.playing && <Cover media={media} size={20} />}
            {audio.playing ? <Equalizer meter={audio.meter} /> : <span className="time">{time(now)}</span>}
          </span>
        </>
      )}
    </button>
  );
}

export function Island() {
  const [state, dispatch] = useReducer(reduce, initialState);
  const shapeRef = useRef<HTMLDivElement>(null);
  const now = useClock();
  const eyes = useEyes(state.mode);
  const audio = useAudioLevels(state.mode !== "hidden");
  const media = useMedia();
  const coverColor = useCoverColor(media.state ? media.cover : null); // tints the gradients
  const look = useLook();
  const glass = useGlass(look.look === "glass", look.tint);
  useMorph(shapeRef, shapeFor(state.mode, Boolean(media.state?.playing && syncedLines(media))));
  // glass: the wallpaper under the window, pinned to the screen while the shape moves
  const backdrop = look.look === "glass" && (
    <span className="backdrop" style={glass.backdrop ? { backgroundImage: `url(${glass.backdrop})` } : undefined} />
  );

  const expanded = state.mode === "expanded";
  useEffect(() => {
    bridge().setFocused(expanded);
  }, [expanded]);

  // Is the pointer over the island? Asked on every pointer move instead of trusting enter/leave
  // events: the content is swapped under the pointer when the mode changes, and while the window
  // is click-through Electron only forwards moves.
  const inside = useRef(false);
  const lastActivity = useRef(Date.now()); // for the auto-hide
  useEffect(() => {
    const set = (now: boolean) => {
      if (now === inside.current) return;
      inside.current = now;
      bridge().setInteractive(now);
      dispatch({ type: now ? "pointerEnter" : "pointerLeave" });
    };
    const onMove = (e: PointerEvent) => {
      const over = Boolean(shapeRef.current?.contains(e.target as Node));
      if (over) lastActivity.current = Date.now();
      set(over);
    };
    const onLeaveWindow = () => set(false);
    document.addEventListener("pointerover", onMove);
    document.addEventListener("pointermove", onMove);
    document.documentElement.addEventListener("pointerleave", onLeaveWindow);
    return () => {
      document.removeEventListener("pointerover", onMove);
      document.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeaveWindow);
    };
  }, []);

  // A chirp for every change of shape: up when it opens, down when it closes.
  const previousMode = useRef(state.mode);
  useEffect(() => {
    const sound = soundForTransition(previousMode.current, state.mode);
    previousMode.current = state.mode;
    if (sound) play(sound);
  }, [state.mode]);

  useEffect(() => {
    lastActivity.current = Date.now(); // a new mode starts the auto-hide countdown afresh
    if (state.mode !== "hidden") return;
    inside.current = false;
    bridge().setInteractive(false);
  }, [state.mode]);

  // Full screen and "keep hidden" conceal the island; the shortcut calls it back.
  useEffect(() => {
    const keepHidden = bridge().config().keepHidden;
    if (keepHidden) dispatch({ type: "conceal" });
    const offFull = bridge().onFullScreen(on => {
      if (on) dispatch({ type: "conceal" });
      else if (!keepHidden) dispatch({ type: "reveal" });
    });
    const offShortcut = bridge().onShortcut(() => dispatch({ type: "shortcut" }));
    return () => {
      offFull();
      offShortcut();
    };
  }, []);

  // ...and once you leave it alone for 2 s, it slides away again.
  const stateRef = useRef(state);
  stateRef.current = state;
  useEffect(() => {
    const t = setInterval(() => {
      if (shouldAutoHide(stateRef.current, inside.current, Date.now() - lastActivity.current)) {
        dispatch({ type: "autoHide" });
      }
    }, 150);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const onBlur = () => dispatch({ type: "blur" });
    const onKey = (e: KeyboardEvent) => {
      lastActivity.current = Date.now();
      if (e.key === "Escape") dispatch({ type: "escape" });
    };
    window.addEventListener("blur", onBlur);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <div
      ref={shapeRef}
      className="island"
      data-mode={state.mode}
      data-look={look.look}
      style={{
        ...(coverColor ? { "--tint": css(coverColor) } : {}),
        ...(glass.tint ? { "--glass": css(glass.tint) } : {}),
      } as CSSProperties}
    >
      {/* the curves where the island meets the top edge of the screen, like a notch */}
      <span className="ear left" aria-hidden="true">{backdrop}</span>
      <span className="ear right" aria-hidden="true">{backdrop}</span>
      <div className="body">
        {backdrop}
        <Content
          key={state.mode}
          state={state}
          now={now}
          eyes={eyes}
          audio={audio}
          media={media}
          look={look}
          // with a song showing, clicking the island opens straight on Music
          onOpen={() => dispatch(media.state ? { type: "selectTab", tab: "music" } : { type: "click" })}
          onTab={tab => {
            if (tab !== state.tab) play("tick");
            dispatch({ type: "selectTab", tab });
          }}
          onClose={() => dispatch({ type: "escape" })}
        />
      </div>
    </div>
  );
}
