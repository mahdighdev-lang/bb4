import { Component, type CSSProperties, type ReactNode, useEffect, useReducer, useRef, useState } from "react";
import { type AudioLevels, useAudioLevels } from "./audio";
import { bridge, platform } from "./bridge";
import { Equalizer } from "./Equalizer";
import { type EyesControl, Eyes, useEyes } from "./Eyes";
import { type HomeData, useHome } from "./homeData";
import { HomePage } from "./Home";
import { type Look, useGlass, useLook } from "./look";
import { shapeFor, useMorph, withNotch } from "./morph";
import { platformText, useNotch } from "./platform";
import { SettingsPage } from "./Settings";
import { ClipboardPage, type NoteControl, NotePage, useClips, useNote } from "./ClipNote";
import { type FocusControl, useFocus } from "./focus";
import { FocusPage, PillAlarm, PillFocus } from "./FocusPage";
import { type PowerChoice, PowerButton, PowerSheet } from "./Power";
import { type AlarmControl, useAlarm } from "./alarm";
import type { Clip } from "./bridge";
import { GOODBYE_MAX_MS, GOODBYE_MS, type Line, POWER_LABELS, goodbye, hello, spoken, welcomeBack } from "./greetings";
import { speak } from "./voice";
import { type ChatControl, useChat } from "./chat";
import { ChatPage } from "./ChatPage";
import { type Agent, type AgentChatsControl, type AgentsControl, shortName, useAgentChats, useAgents } from "./agents";
import { type AgentView, AgentsPage, PillAgent, PillAgentTime } from "./AgentsPage";
import { type VoiceSettings, useVoiceSettings } from "./voiceSettings";
import { play, soundForTransition, soundSettings } from "./sound";
import { PillLyric } from "./Lyrics";
import { type Media, syncedLines, useMedia } from "./media";
import { Cover, MusicPage } from "./Music";
import { Shell } from "./Shell";
import { dialogOpen } from "./dialogs";
import { useCompanion } from "./companion/useCompanion";
import { type TrayControl, useTray } from "./tray";
import { PillPhone, TrayPage } from "./TrayPage";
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

/** The focus timer is going (its countdown is on the pill, which then grows a little). */
const timing = (timer: FocusControl) => timer.focus.phase === "running" || timer.focus.phase === "paused";

/** An agent working, shown on the resting pill (a hello line, while it shows, goes first). */
const pillAgent = (agents: AgentsControl, whisper: string | null): Agent | null => (whisper ? null : agents.working);

function Content({ state, now, eyes, audio, media, look, home, timer, alarm, clips, note, chat, voice, agents, tray, agentChats, onDance, agentView, onAgent, news, whisper, onOpen, onTab, onClose, onPower }: {
  state: IslandState;
  now: Date;
  eyes: EyesControl;
  audio: AudioLevels;
  media: Media;
  look: Look;
  home: HomeData;
  timer: FocusControl;
  alarm: AlarmControl;
  clips: Clip[];
  note: NoteControl;
  chat: ChatControl;
  voice: VoiceSettings;
  agents: AgentsControl;
  tray: TrayControl;
  agentChats: AgentChatsControl;
  onDance: () => void; // "Dance, BB!"
  agentView: AgentView; // which agent the Agents tab shows, its chat or its Agent page
  onAgent: (view: AgentView) => void;
  news: News | null;
  whisper: string | null; // a quiet line on the pill (the hello), where lyrics go
  onPower: (action: PowerChoice) => void;
  onOpen: () => void;
  onTab: (tab: IslandState["tab"]) => void;
  onClose: () => void;
}) {
  const song = media.state;
  const working = pillAgent(agents, whisper); // its mark and word on the left, its time at the end
  // a line of lyrics on the pill; with an agent at work too, its mark and the eyes sit together on
  // the left and the line keeps the middle (the pill widens for both, morph.ts)
  const singing = Boolean(song?.playing && syncedLines(media));
  const phoneOn = Boolean(tray.state?.phone.on);
  const shape = shapeFor(state.mode, singing || Boolean(whisper), timing(timer), alarm.alarm.on, Boolean(working), phoneOn,
    Boolean(working) && audio.playing);
  // Laid out at the mode's final size, so nothing reflows while the shape springs around it.
  const style = { width: shape.width, height: shape.height };
  const [powerOpen, setPowerOpen] = useState(false); // the power sheet under the header
  useEffect(() => setPowerOpen(false), [state.tab]); // another page: it slides away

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
          <PowerButton open={powerOpen} onToggle={() => setPowerOpen(o => !o)} />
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
            <MusicPage media={media} onDance={onDance} />
          ) : state.tab === "home" ? (
            <HomePage home={home} media={media} now={now} onMusic={() => onTab("music")} onSettings={() => onTab("settings")}
              agents={agents} onAgent={(id, working) => { onAgent({ id, detail: working }); onTab("agents"); }} />
          ) : state.tab === "settings" ? (
            <SettingsPage home={home} look={look} voice={voice} />
          ) : state.tab === "tray" ? (
            <TrayPage tray={tray} />
          ) : state.tab === "agents" ? (
            <AgentsPage agents={agents} chats={agentChats} view={agentView} onView={onAgent} />
          ) : state.tab === "chat" ? (
            <ChatPage chat={chat} clips={clips} eyes={eyes} readAloud={voice.readAloud} agents={agents} />
          ) : state.tab === "focus" ? (
            <FocusPage timer={timer} alarm={alarm} />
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
        <PowerSheet open={powerOpen} onPower={onPower} onClose={() => setPowerOpen(false)} />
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
      {state.mode === "rest" && working && <PillAgent agent={working} />}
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
          {whisper ? (
            <span className="pill-lyric whisper" role="status">
              <span key={whisper} className="line">{whisper}</span>
            </span>
          ) : singing && <PillLyric media={media} />}
          <span className="pill-end">
            {working ? (
              // while an agent works, its time takes the clock's place (and the song's cover); the
              // bars stay beside it while sound plays
              <>
                {audio.playing && <Equalizer meter={audio.meter} />}
                <PillAgentTime agent={working} />
              </>
            ) : (
              <>
                {song?.playing && <Cover media={media} size={20} />}
                {/* the clock and the bars trade places with a quick roll */}
                <span className="swap" key={audio.playing ? "bars" : "clock"}>
                  {audio.playing ? <Equalizer meter={audio.meter} /> : <span className="time">{time(now)}</span>}
                </span>
              </>
            )}
            {/* the focus countdown at the very end, in room of its own (morph.ts) */}
            {timing(timer) && <PillFocus timer={timer} />}
            {alarm.alarm.on && <PillAlarm alarm={alarm} />}
            {phoneOn && <PillPhone />}
          </span>
        </>
      )}
    </button>
  );
}

export function Island() {
  const [state, dispatch] = useReducer(reduce, initialState);
  const shapeRef = useRef<HTMLDivElement>(null);
  const notch = useNotch(); // a Mac's camera notch, which the island grows out of
  const now = useClock();
  const [audioRun, setAudioRun] = useState(0); // a new number listens to the PC's sound afresh
  const audio = useAudioLevels(state.mode !== "hidden", audioRun);
  const media = useMedia();
  const look = useLook();
  // BB, the companion (src/companion): out of the notch when you're away, dancing to music,
  // carrying Tray files
  const bb = useCompanion({
    enabled: look.companion, concealed: state.concealed, expanded: state.mode === "expanded", music: audio.playing,
    meter: audio.meter, dances: look.dances, errands: look.errands,
  });
  // something playing, or BB out (the eyes you see are BB's): the island's eyes count you as busy
  const eyes = useEyes(state.mode, Boolean(media.state?.playing) || audio.playing || bb.out);
  const coverColor = useCoverColor(media.state ? media.cover : null); // tints the gradients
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
  // The alarm: a peek that stays (and BB calling out, below) until you stop or snooze it.
  const alarm = useAlarm(ringing => {
    if (ringing) {
      setNews({ title: "Alarm", sub: "Click to stop or snooze", tab: "focus" });
      eyes.show("surprised", 3000);
      dispatch({ type: "nudge" });
    } else {
      setNews(null);
      if (!inside.current) dispatch({ type: "settle" });
    }
  });

  // BB says it out loud too, in BB4's voice, when sounds are on and a voice is installed.
  const hasVoice = useRef(false);
  hasVoice.current = voice.available;
  const sayAloud = (line: Line): Promise<void> =>
    hasVoice.current && soundSettings().on ? speak(spoken(line)).done.catch(() => {}) : Promise.resolve();

  // Hello when the island starts (with BB4, at sign-in too): a peek with a warm greeting, or just
  // a line on the pill (Settings → Starting).
  const greeted = useRef(false);
  const lookRef = useRef(look);
  lookRef.current = look;
  const [whisper, setWhisper] = useState<string | null>(null);
  useEffect(() => {
    if (!whisper) return;
    const t = setTimeout(() => setWhisper(null), 3600); // each line stays a moment, then the pill settles
    return () => clearTimeout(t);
  }, [whisper]);
  const greetLater = useRef<ReturnType<typeof setTimeout>>(undefined);
  const greet = (line: Line) => {
    clearTimeout(greetLater.current);
    if (lookRef.current.greet === "line") {
      // quietly (no voice, no chirp): the words on the pill, where lyrics go, two lines one
      // after the other, while BB hops about happily (styles.css "joyful")
      eyes.show("happy", 6500);
      setWhisper(line.title);
      greetLater.current = setTimeout(() => setWhisper(line.sub), 2600);
      return;
    }
    play("wake");
    eyes.show("happy", 4000);
    setNews({ ...line, tab: "chat" });
    dispatch({ type: "nudge" });
    void sayAloud(line);
  };
  // ...and again when the PC wakes from sleep or hibernation (main.cjs waits for you to sign in)
  useEffect(() => bridge().onWake(() => {
    setAudioRun(n => n + 1); // the sound devices may have changed while it slept
    greet(welcomeBack(new Date()));
  }), []);
  useEffect(() => {
    if (greeted.current) return;
    greeted.current = true;
    const t = setTimeout(() => greet(hello(new Date())), 1800);
    return () => {
      clearTimeout(t);
      clearTimeout(greetLater.current);
    };
  }, []);

  // Goodbye before the PC sleeps, hibernates, restarts or shuts down, or BB4 quits: a peek, BB's
  // love eyes, the words out loud, then (after at least 2 s) the action itself. Quietly (the same
  // setting as the hello): just the words on the pill while BB dances, no voice, no chirp.
  const farewell = async (action: PowerChoice) => {
    const line = goodbye(action);
    dispatch({ type: "escape" });
    eyes.show("love", 6000);
    if (lookRef.current.greet === "line") {
      setWhisper(`${line.title} ${line.sub}`);
      await new Promise(r => setTimeout(r, GOODBYE_MS + 400)); // a moment longer to read it
    } else {
      setNews(line);
      play("love");
      dispatch({ type: "nudge" });
      await Promise.race([
        Promise.all([sayAloud(line), new Promise(r => setTimeout(r, GOODBYE_MS))]),
        new Promise(r => setTimeout(r, GOODBYE_MAX_MS)),
      ]);
    }
    if (action === "quit") {
      // BB4 stops, then the island closes (electron/main.cjs); it stays only if BB4 wouldn't stop
      if ((await bridge().quit()) !== "ok") {
        setNews({ title: "BB4 didn't close", sub: `Try again, or quit it from ${platformText(platform()).quitFrom}.` });
      }
      return;
    }
    const result = await bridge().power(action);
    const words = platformText(platform());
    if (result === "off") setNews({ title: "Hibernate is off", sub: `${words.system} has hibernation switched off on this ${words.computer}.` });
    else if (result !== "ok") setNews({ title: "That didn't work", sub: `${words.system} didn't ${POWER_LABELS[action].toLowerCase()}.` });
  };
  const watchingChat = useRef(false);
  watchingChat.current = expanded && state.tab === "chat";
  const chat = useChat(answer => {
    if (watchingChat.current) return;
    const by = { claude: "Claude", codex: "Codex", antigravity: "Antigravity" }[answer.agent ?? "claude"];
    tell({ title: `${by} answered`, sub: answer.content.replace(/\s+/g, " ").slice(0, 80), tab: "chat" });
  });
  // The agents: while one works the pill shows it; when it's done, BB tells you (like an answer).
  const [agentView, setAgentView] = useState<AgentView>({ id: "claude", detail: false });
  const watchingAgents = useRef(false);
  watchingAgents.current = expanded && state.tab === "agents";
  const agents = useAgents(expanded && (state.tab === "agents" || state.tab === "home"), agent => {
    if (!watchingAgents.current) setAgentView({ id: agent.id, detail: true });
    if (watchingAgents.current) {
      play("done");
      eyes.show("happy", 3000);
      return;
    }
    setNews({ title: `${agent.name} is done`, sub: agent.task?.title ?? "Its task has finished.", tab: "agents" });
    play("done");
    eyes.show("happy", 4000);
    dispatch({ type: "nudge" });
  });
  // Chatting with an agent: an answer that arrives while you're elsewhere peeks, like BB4's own.
  const agentChats = useAgentChats((id, answer) => {
    const a = agents.info?.agents.find(x => x.id === id);
    if (watchingAgents.current) return;
    setAgentView({ id, detail: false });
    tell({ title: `${a ? shortName(a) : "Your agent"} answered`, sub: answer.replace(/\s+/g, " ").slice(0, 80), tab: "agents" });
  });
  const agentLook = agents.finished ? (agents.finished.limit.limited ? "error" : "done") : agents.working ? "busy" : undefined;
  const onPill = pillAgent(agents, whisper);
  // The Tray: a file from the phone peeks with its name (unless you're looking at the Tray).
  const watchingTray = useRef(false);
  watchingTray.current = expanded && state.tab === "tray";
  const tray = useTray(expanded && state.tab === "tray", file => {
    bb.errand("fetch"); // BB flies off and comes back with it
    if (watchingTray.current) {
      play("done");
      return;
    }
    tell({ title: "From your phone", sub: file.name, tab: "tray" });
  }, () => bb.errand("send"));
  useMorph(shapeRef, withNotch(shapeFor(state.mode, Boolean(whisper || (media.state?.playing && syncedLines(media))), timing(timer), alarm.alarm.on, Boolean(onPill), Boolean(tray.state?.phone.on),
    Boolean(onPill) && audio.playing), notch));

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
    // Chromium also sends pointer events when a window appears or goes away over this one (BB's,
    // when it comes out or flies home) without the mouse moving: those aren't you arriving or
    // leaving, so a real event at the very same screen spot as the last one is let go.
    let lastAt: { x: number; y: number } | null = null;
    const unmoved = (e: PointerEvent) => {
      const same = e.isTrusted && lastAt !== null && e.screenX === lastAt.x && e.screenY === lastAt.y;
      lastAt = { x: e.screenX, y: e.screenY };
      return same;
    };
    const onMove = (e: PointerEvent) => {
      if (unmoved(e)) return;
      const over = Boolean(shapeRef.current?.contains(e.target as Node));
      if (over) lastActivity.current = Date.now();
      set(over);
    };
    const onLeaveWindow = (e: PointerEvent) => {
      if (!unmoved(e)) set(false);
    };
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
    if (!news || alarm.ringing) return; // a ringing alarm stays until Stop or Snooze
    const t = setTimeout(() => {
      if (!inside.current) dispatch({ type: "settle" });
      setNews(null);
    }, 5000);
    return () => clearTimeout(t);
  }, [news, alarm.ringing]);

  // While the alarm rings: BB calls out every 1.6 s (it gives up after a minute, alarm.ts).
  useEffect(() => {
    if (!alarm.ringing) return;
    play("attention", { alarm: true }); // rings even while BB is silent
    const t = setInterval(() => {
      play("attention", { alarm: true });
      eyes.show("surprised", 1200);
    }, 1600);
    return () => clearInterval(t);
  }, [alarm.ringing]);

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
    // Clicking elsewhere closes the island, except on the Tray: you go back and forth between it,
    // your files and your phone, so it stays until you close it (and while one of its own
    // dialogs has the focus).
    const onBlur = () => {
      const s = stateRef.current;
      if (dialogOpen() || (s.mode === "expanded" && s.tab === "tray")) return;
      dispatch({ type: "blur" });
    };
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
      className={`island${whisper ? " joyful" : ""}`}
      data-mode={state.mode}
      data-look={look.look}
      data-agent={agentLook}
      data-bb={bb.out ? "out" : undefined}
      style={{
        ...(notch ? { "--notch": `${notch.top}px` } : {}),
        ...(coverColor ? { "--tint": css(coverColor) } : {}),
        ...(glass.tint ? { "--glass": css(glass.tint) } : {}),
      } as CSSProperties}
    >
      {/* what you see of the island: one shape, body and the curves into the top edge (morph.ts) */}
      <Shell glass={look.look === "glass"} backdrop={glass.backdrop} blurred={glass.blurred} />
      <div className="body">
        <Recover onError={() => dispatch({ type: "escape" })}>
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
            alarm={alarm}
            clips={clips}
            note={note}
            chat={chat}
            voice={voice}
            agents={agents}
            tray={tray}
            onDance={() => {
              const what = bb.dance();
              play(what === "dance" ? "happy" : "angry"); // cross without music to dance to
            }}
            agentChats={agentChats}
            agentView={agentView}
            onAgent={setAgentView}
            news={news}
            whisper={whisper}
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
        </Recover>
      </div>
    </div>
  );
}

/** If a page breaks, the island doesn't go blank: it notes the error, closes back to the pill and
 *  draws its content afresh (the shape and the eyes' state live outside, so they carry on). */
class Recover extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error("The island recovered from an error:", error);
    this.props.onError();
    setTimeout(() => this.setState({ failed: false }), 0);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}
