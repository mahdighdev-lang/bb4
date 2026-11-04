// The Chat page: ask BB4 by typing or talking. Quick actions work on what you copied last. Live
// talk: you speak, BB4 answers out loud in its voice, then listens again until you say "stop".
import { AgentMark } from "./AgentsPage";
import type { AgentsControl } from "./agents";
const AGENT_NAMES = { claude: "Claude", codex: "Codex", antigravity: "Antigravity" } as const;
import { type FormEvent, useEffect, useRef, useState } from "react";
import type { Clip } from "./bridge";
import { type ChatControl, QUICK_ACTIONS, quickPrompt } from "./chat";
import { type EyesControl, Eyes } from "./Eyes";
import { type Listening, type Speaking, isGoodbye, listen, speak, transcribe } from "./voice";

type TalkState = "off" | "listening" | "thinking" | "speaking";

const TALK_LABEL: Record<TalkState, string> = {
  off: "",
  listening: "Listening… say \"stop\" to end",
  thinking: "BB4 is thinking…",
  speaking: "Speaking… (tap Talk to end)",
};

const QUICK_ICONS: Record<string, string> = {
  explain: "M12 3a6 6 0 0 0-3.5 10.9V16h7v-2.1A6 6 0 0 0 12 3zM9.5 20h5",
  spelling: "M4 12l4 4 6-8M14 18h6",
  translate: "M4 5h8M8 3v2c0 4-2 7-4 8M6 9c1 2 3 4 6 4M13 21l4-9 4 9M14.5 18h5",
  summarize: "M4 6h16M4 12h12M4 18h8",
};

const icon = (d: string, size = 16) => (
  <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
);
const MIC = "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3";
const WAVE = "M3 12h2M7 8v8M11 5v14M15 8v8M19 11v2";
const SEND = "M12 19V5M5 12l7-7 7 7";

/** BB4 Agents: which agent answers in Chat. Picking one puts it first in your order (the same
 *  order as the Agents tab); when it's at its limit or signed out, the next one still answers. */
function AnswerWith({ agents }: { agents: AgentsControl }) {
  const info = agents.info;
  if (!info) return null;
  const choices = info.order.map(id => info.agents.find(a => a.id === id)!).filter(a => a.installed && a.chat?.available);
  if (choices.length < 2) return null;
  const first = choices.find(a => !a.limit.limited) ?? choices[0];
  return (
    <div className="answer-with" role="radiogroup" aria-label="Answers from">
      <span className="muted small">Answers from</span>
      {choices.map(a => (
        <button key={a.id} type="button" role="radio" aria-checked={a.id === info.preferred}
          className={`answer-choice${a.limit.limited ? " limited" : ""}`}
          title={a.limit.limited ? `${AGENT_NAMES[a.id]} is at its limit; the next one answers for now` : `${AGENT_NAMES[a.id]} answers first`}
          onClick={() => void agents.prefer(a.id)}>
          <AgentMark id={a.id} size={13} />
          {AGENT_NAMES[a.id]}
          {a.limit.limited && <span className="usage-chip out">limit</span>}
        </button>
      ))}
      {first.id !== info.preferred && <span className="muted small">· {AGENT_NAMES[first.id]} for now</span>}
    </div>
  );
}

export function ChatPage({ chat, clips, eyes, readAloud, agents }: {
  agents: AgentsControl;
  chat: ChatControl;
  clips: Clip[];
  eyes: EyesControl;
  readAloud: boolean;
}) {
  const [text, setText] = useState("");
  const [talk, setTalk] = useState<TalkState>("off");
  const [dictating, setDictating] = useState(false);
  const [level, setLevel] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const listening = useRef<Listening | null>(null);
  const speaking = useRef<Speaking | null>(null);
  const talkOn = useRef(false);
  const end = useRef<HTMLDivElement>(null);

  // A block body on purpose: Chromium's scrollIntoView returns a Promise now, and an effect that
  // returns one makes React call it as a cleanup when the page closes (and the island went blank).
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: "end" });
  }, [chat.messages.length, chat.busy]);

  // Leaving the page ends any listening or speaking.
  useEffect(() => () => {
    talkOn.current = false;
    listening.current?.stop();
    speaking.current?.stop();
  }, []);

  const say = async (answer: string) => {
    speaking.current = speak(answer);
    await speaking.current.done;
    speaking.current = null;
  };

  const ask = async (question: string) => {
    eyes.show("curious", 60_000); // thinking
    const answer = await chat.send(question);
    eyes.show(answer ? "happy" : "sad", 2500);
    return answer;
  };

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    const q = text.trim();
    if (!q || chat.busy) return;
    setText("");
    const answer = await ask(q);
    if (answer && readAloud) await say(answer.content);
  };

  const quick = (action: (typeof QUICK_ACTIONS)[number]) => {
    const copied = clips[0]?.text;
    if (!copied) {
      setNote("Copy some text first, then pick what to do with it.");
      return;
    }
    setNote(null);
    void ask(quickPrompt(action, copied)).then(a => {
      if (a && readAloud) void say(a.content);
    });
  };

  // One-off dictation into the message box.
  const dictate = async () => {
    if (dictating) return listening.current?.stop();
    setDictating(true);
    try {
      listening.current = listen(setLevel);
      const recording = await listening.current.done;
      const words = recording && (await transcribe(recording));
      if (words) setText(t => (t ? `${t} ${words}` : words));
      else setNote("Didn't catch that. Try again a little closer to the mic.");
    } catch {
      setNote("The microphone isn't available.");
    } finally {
      listening.current = null;
      setDictating(false);
    }
  };

  // Live talk: listen, answer out loud, listen again; "stop" (or the Talk button) ends it.
  const toggleTalk = async () => {
    if (talkOn.current) {
      talkOn.current = false;
      listening.current?.stop();
      speaking.current?.stop();
      setTalk("off");
      return;
    }
    talkOn.current = true;
    setNote(null);
    let misses = 0;
    try {
      while (talkOn.current) {
        setTalk("listening");
        eyes.show("curious", 30_000);
        listening.current = listen(setLevel);
        const recording = await listening.current.done;
        listening.current = null;
        if (!talkOn.current) break;
        const words = recording && (await transcribe(recording));
        if (!words) {
          if (++misses >= 2) break; // nobody's talking: stop listening
          continue;
        }
        misses = 0;
        if (isGoodbye(words)) break;
        setTalk("thinking");
        const answer = await ask(words);
        if (!answer || !talkOn.current) break;
        setTalk("speaking");
        await say(answer.content);
      }
    } catch {
      setNote("The microphone isn't available.");
    } finally {
      talkOn.current = false;
      setTalk("off");
      eyes.show("happy", 1500);
    }
  };

  const empty = chat.messages.length === 0;
  return (
    <div className={`chat${empty ? " empty-chat" : ""}`}>
      {empty ? (
        <div className="chat-hello">
          <Eyes control={eyes} size="l" />
          <h1>What can I do for you?</h1>
          <p className="muted">Your agents answer (Claude, Codex), or let them work on what you copied.</p>
          <div className="quick" role="group" aria-label="Do something with what you copied">
            {QUICK_ACTIONS.map(a => (
              <button key={a.id} className={`quick-action ${a.id}`} onClick={() => quick(a)} disabled={chat.busy}>
                {icon(QUICK_ICONS[a.id])}
                {a.label}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="chat-log" aria-label="Conversation" role="log">
          {chat.messages.map(m => (
            <div key={m.id} className={`bubble ${m.role}${m.agent ? " from-agent" : ""}`}>
              {m.agent && (
                <span className="bubble-from" title={m.skipped ? `Asked ${AGENT_NAMES[m.agent]}: ${m.skipped.map(x => `${AGENT_NAMES[x.agent]} ${x.why}`).join(", ")}` : undefined}>
                  <AgentMark id={m.agent} size={12} /> {AGENT_NAMES[m.agent]}
                  {m.skipped && <span className="muted"> · {m.skipped.map(x => `${AGENT_NAMES[x.agent]} ${x.why}`).join(", ")}</span>}
                </span>
              )}
              <span className="bubble-text">{m.content}</span>
              {m.role === "assistant" && (
                <button className="speak-again" onClick={() => void say(m.content)} aria-label="Read aloud" title="Read aloud">
                  {icon("M4 10v4h4l5 4V6L8 10zM16 9a4 4 0 0 1 0 6", 14)}
                </button>
              )}
            </div>
          ))}
          {chat.busy && <div className="bubble assistant thinking" aria-label="BB4 is thinking"><i /><i /><i /></div>}
          <div ref={end} />
        </div>
      )}

      {(note || chat.error || talk !== "off") && (
        <p className={`chat-note${chat.error ? " error-text" : ""}`} role="status">
          {talk !== "off" ? TALK_LABEL[talk] : chat.error ?? note}
        </p>
      )}

      <AnswerWith agents={agents} />
      <form className="ask" onSubmit={submit}>
        <input
          aria-label="Ask BB4"
          placeholder="Ask your agents something…"
          value={text}
          onChange={e => setText(e.target.value)}
          disabled={talk !== "off"}
        />
        <button
          type="button"
          className={`round mic${dictating ? " on" : ""}`}
          aria-label={dictating ? "Stop dictating" : "Dictate"}
          aria-pressed={dictating}
          title="Dictate"
          onClick={() => void dictate()}
          disabled={talk !== "off"}
          style={dictating ? { boxShadow: `0 0 0 ${2 + level * 8}px hsl(var(--hue) 85% 60% / 0.35)` } : undefined}
        >
          {icon(MIC)}
        </button>
        <button
          type="button"
          className={`round talk${talk !== "off" ? " on" : ""}`}
          aria-label={talk !== "off" ? "End the conversation" : "Talk with BB4"}
          aria-pressed={talk !== "off"}
          title="Talk: BB4 listens and answers out loud"
          onClick={() => void toggleTalk()}
          style={talk === "listening" ? { boxShadow: `0 0 0 ${2 + level * 8}px hsl(var(--hue) 85% 60% / 0.35)` } : undefined}
        >
          {icon(WAVE)}
        </button>
        <button type="submit" className="round send" aria-label="Send" disabled={!text.trim() || chat.busy || talk !== "off"}>
          {icon(SEND)}
        </button>
      </form>
    </div>
  );
}
