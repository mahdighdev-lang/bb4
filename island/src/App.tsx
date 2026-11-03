import { type CSSProperties, useEffect, useReducer, useRef, useState } from "react";
import { type AudioLevels, useAudioLevels } from "./audio";
import { bridge } from "./bridge";
import { Equalizer } from "./Equalizer";
import { type EyesControl, Eyes, useEyes } from "./Eyes";
import { type HomeData, useHome } from "./homeData";
import { HomePage } from "./Home";
import { type Look, useGlass, useLook } from "./look";
import { shapeFor, useMorph } from "./morph";
import { SettingsPage } from "./Settings";
import { ClipboardPage, type NoteControl, NotePage, useClips, useNote } from "./ClipNote";
import { type FocusControl, useFocus } from "./focus";
import { FocusPage, PillFocus } from "./FocusPage";
import type { Clip, PowerAction } from "./bridge";
import { GOODBYE_MAX_MS, GOODBYE_MS, type Line, POWER_LABELS, goodbye, hello, spoken } from "./greetings";
import { speak } from "./voice";
import { type ChatControl, useChat } from "./chat";
import { ChatPage } from "./ChatPage";
import { type VoiceSettings, useVoiceSettings } from "./voiceSettings";
import { play, soundForTransition, soundSettings } from "./sound";
import { PillLyric } from "./Lyrics";
import { type Media, syncedLines, useMedia } from "./media";
import { Cover, MusicPage } from "./Music";
import { Shell } from "./Shell";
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

/** Something to tell in a peek: a timer ended, BB4 answered. `tab`: where a click takes you. */
export interface News {
  title: string;
  sub: string;
  tab?: IslandState["tab"];
}

function Content({ state, now, eyes, audio, media, look, home, timer, clips, note, chat, voice, news, onOpen, onTab, onClose, onPower }: {
  state: IslandState;
  now: Date;
  eyes: EyesControl;
  audio: AudioLevels;
  media: Media;
  look: Look;
  home: HomeData;
  timer: FocusControl;
  clips: Clip[];
  note: NoteControl;
  chat: ChatControl;
  voice: VoiceSettings;
  news: News | null;
  onPower: (action: PowerAction) => void;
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
          <button
            id="settings-button"
            className="close settings-button"
            aria-label="Settings"
            aria-pressed={state.tab === "settings"}
            title="Settings"
            onClick={() => onTab("settings")}
          >
            {TAB_INFO.settings.icon}
          </button>
          <button className="close" aria-label="Close the island" title="Close (Esc)" onClick={onClose}>
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
        <section
          id="island-panel"
          role="tabpanel"
          aria-labelledby={state.tab === "settings" ? "settings-button" : `tab-${state.tab}`}
          className={`panel${state.tab === "settings" ? " scroll" : ""}`}
          key={state.tab}
        >
          {state.tab === "music" ? (
            <MusicPage media={media} />
          ) : state.tab === "home" ? (
            <HomePage home={home} media={media} now={now} onMusic={() => onTab("music")} onSettings={() => onTab("settings")} onPower={onPower} />
          ) : state.tab === "settings" ? (
            <SettingsPage home={home} look={look} eyes={eyes} voice={voice} />
          ) : state.tab === "chat" ? (
            <ChatPage chat={chat} clips={clips} eyes={eyes} readAloud={voice.readAloud} />
          ) : state.tab === "focus" ? (
            <FocusPage timer={timer} />
          ) : state.tab === "clipboard" ? (
            <ClipboardPage clips={clips} note={note} />
          ) : state.tab === "note" ? (
            <NotePage note={note} />
          ) : (
            <>
              <h1>{info.label}</h1>
              <p>{info.blurb}</p>
              <p className="soon">Coming in part {info.part} of the island plan.</p>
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
      {state.mode === "peek" && news ? (
        <>
          <span className="peek-text song-text">
            <span className="title">{news.title}</span>
            <span className="sub">{news.sub}</span>
          </span>
          <span className="time">{time(now)}</span>
        </>
      ) : state.mode === "peek" && song ? (
        <>
          <Cover media={media} size={40} />
          <span className="peek-text song-text">
            <span className="title">{song.title || "Unknown title"}</span>
            <span className="sub">{song.artist || song.app_name}</span>
          </span>
          <span className="swap" key={audio.playing ? "bars" : "clock"}>
            {audio.playing ? <Equalizer meter={audio.meter} size="m" /> : <span className="time">{time(now)}</span>}
          </span>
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
            {(timer.focus.phase === "running" || timer.focus.phase === "paused") && <PillFocus timer={timer} />}
            {song?.playing && <Cover media={media} size={20} />}
            {/* the clock and the bars trade places with a quick roll */}
            <span className="swap" key={audio.playing ? "bars" : "clock"}>
              {audio.playing ? <Equalizer meter={audio.meter} /> : <span className="time">{time(now)}</span>}
            </span>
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
  const audio = useAudioLevels(state.mode !== "hidden");
  const media = useMedia();
  const eyes = useEyes(state.mode, Boolean(media.state?.playing) || audio.playing);
  const coverColor = useCoverColor(media.state ? media.cover : null); // tints the gradients
  const look = useLook();
  const glass = useGlass(look.look === "glass", look.tint);
  const expanded = state.mode === "expanded";
  const home = useHome(expanded && state.tab === "home");
  const clips = useClips();
  const note = useNote();
  const voice = useVoiceSettings();
  // News (a timer ended, BB4 answered while you were elsewhere): a peek, BB delighted, its chatter.
  const [news, setNews] = useState<News | null>(null);
  const tell = (n: News) => {
    setNews(n);
    play("done");
    eyes.show("love", 4000);
    dispatch({ type: "nudge" });
  };
  const timer = useFocus(() => tell({ title: "Time's up!", sub: "Your focus time is done. Nice work!", tab: "focus" }));

  // BB says it out loud too, in BB4's voice, when sounds are on and a voice is installed.
  const hasVoice = useRef(false);
  hasVoice.current = voice.available;
  const sayAloud = (line: Line): Promise<void> =>
    hasVoice.current && soundSettings().on ? speak(spoken(line)).done.catch(() => {}) : Promise.resolve();

  // Hello when the island starts (with BB4, at sign-in too): a peek with a warm greeting.
  const greeted = useRef(false);
  useEffect(() => {
    if (greeted.current) return;
    greeted.current = true;
    const t = setTimeout(() => {
      const line = hello(new Date());
      setNews({ ...line, tab: "chat" });
      eyes.show("happy", 4000);
      play("wake");
      dispatch({ type: "nudge" });
      void sayAloud(line);
    }, 1800);
    return () => clearTimeout(t);
  }, []);

  // Goodbye before the PC sleeps, hibernates, restarts or shuts down: a peek, BB's love eyes,
  // the words out loud, then (after at least 2 s) the power action itself.
  const farewell = async (action: PowerAction) => {
    const line = goodbye(action);
    dispatch({ type: "escape" });
    setNews(line);
    eyes.show("love", 6000);
    play("love");
    dispatch({ type: "nudge" });
    await Promise.race([
      Promise.all([sayAloud(line), new Promise(r => setTimeout(r, GOODBYE_MS))]),
      new Promise(r => setTimeout(r, GOODBYE_MAX_MS)),
    ]);
    const result = await bridge().power(action);
    if (result === "off") setNews({ title: "Hibernate is off", sub: "Windows has hibernation switched off on this PC." });
    else if (result !== "ok") setNews({ title: "That didn't work", sub: `Windows didn't ${POWER_LABELS[action].toLowerCase()}.` });
  };
  const watchingChat = useRef(false);
  watchingChat.current = expanded && state.tab === "chat";
  const chat = useChat(answer => {
    if (watchingChat.current) return;
    tell({ title: "BB4 answered", sub: answer.content.replace(/\s+/g, " ").slice(0, 80), tab: "chat" });
  });
  useMorph(shapeRef, shapeFor(state.mode, Boolean(media.state?.playing && syncedLines(media))));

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

  // An app in full screen (or maximized, or always: Settings → "Hide the island", or
  // BB4_ISLAND_KEEP_HIDDEN) conceals the island; the shortcut calls it back.
  const covered = useRef(false); // what Electron last said about the app in front
  const hideMode = bridge().config().keepHidden ? "always" : look.hide;
  const hideRef = useRef(hideMode);
  hideRef.current = hideMode;
  useEffect(() => {
    const apply = () => dispatch({ type: hideRef.current === "always" || covered.current ? "conceal" : "reveal" });
    bridge().setHideMaximized(hideMode === "maximized");
    apply();
    const offFull = bridge().onFullScreen(on => {
      covered.current = on;
      apply();
    });
    return offFull;
  }, [hideMode]);

  useEffect(() => bridge().onShortcut(() => dispatch({ type: "shortcut" })), []);

  // A peek with news goes back after 5 s, unless the pointer is on it; the news is then over.
  useEffect(() => {
    if (!news) return;
    const t = setTimeout(() => {
      if (!inside.current) dispatch({ type: "settle" });
      setNews(null);
    }, 5000);
    return () => clearTimeout(t);
  }, [news]);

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
      {/* what you see of the island: one shape, body and the curves into the top edge (morph.ts) */}
      <Shell glass={look.look === "glass"} backdrop={glass.backdrop} blurred={glass.blurred} />
      <div className="body">
        <Content
          key={state.mode}
          state={state}
          now={now}
          eyes={eyes}
          audio={audio}
          media={media}
          look={look}
          home={home}
          timer={timer}
          clips={clips}
          note={note}
          chat={chat}
          voice={voice}
          news={news}
          onPower={a => void farewell(a)}
          // news opens its page; with a song showing, clicking the island opens straight on Music
          onOpen={() => {
            if (news?.tab) {
              dispatch({ type: "selectTab", tab: news.tab });
              setNews(null);
            } else dispatch(media.state ? { type: "selectTab", tab: "music" } : { type: "click" });
          }}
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
