// The Agents tab: Claude, ChatGPT/Codex and Antigravity with their state and limits, the one you
// prefer, and the Agent page (what one is doing right now). Also the pill's "working" part and
// the strip on Home. The marks are simple shapes drawn for BB4, not the companies' logos.
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import {
  type Agent, type AgentChatsControl, type AgentId, type AgentsControl, type Limit, PHASES, doing, elapsed, handoff,
  nextAgent, phaseLine, phaseOf, shortName, stale, until,
} from "./agents";
import { bridge } from "./bridge";

const COLORS: Record<AgentId, string> = { claude: "#e08a5f", codex: "#cfd3dc", antigravity: "#7aa7ff" };

/** While its agent works the mark ticks round, an eighth of a turn every TICK_MS. A spin that never
 *  stopped had the graphics card draw every frame (144 a second here); a tick draws only while
 *  it moves. */
export const TICK_MS = 1400;

function useTick(on: boolean): number {
  const [turns, setTurns] = useState(0);
  useEffect(() => {
    if (!on || (typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches)) return;
    const t = setInterval(() => setTurns(n => n + 1), TICK_MS);
    return () => clearInterval(t);
  }, [on]);
  return turns;
}

export function AgentMark({ id, size = 18, spin = false }: { id: AgentId; size?: number; spin?: boolean }) {
  const turns = useTick(spin);
  const shapes: Record<AgentId, ReactNode> = {
    // a soft eight-pointed spark
    claude: (
      <g stroke="currentColor" strokeWidth="2.6" strokeLinecap="round">
        {[0, 45, 90, 135].map(r => <path key={r} d="M12 4v16" transform={`rotate(${r} 12 12)`} />)}
      </g>
    ),
    // a hexagon with a prompt inside
    codex: (
      <g fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round">
        <path d="M12 2.8 20 7.4v9.2L12 21.2 4 16.6V7.4z" />
        <path d="m8.6 10 2.4 2-2.4 2M12.6 14.4h3" />
      </g>
    ),
    // an arch with something floating above it
    antigravity: (
      <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <path d="M5 20v-5a7 7 0 0 1 14 0v5" />
        <circle cx="12" cy="5.2" r="2" fill="currentColor" stroke="none" />
      </g>
    ),
  };
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true"
      className={`agent-mark${spin ? " spin" : ""}`} style={{ color: COLORS[id], transform: turns ? `rotate(${turns * 45}deg)` : undefined }}>
      {shapes[id]}
    </svg>
  );
}

/** Re-renders every second while `on` (for the timers). */
function useSeconds(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [on]);
  return now;
}

const stateWords = (a: Agent) =>
  !a.installed ? "Not on this PC" :
  a.state === "working" ? "Working" :
  a.state === "waiting" ? "Waiting for you" :
  a.state === "idle" ? (a.open_sessions ? `Open · ${a.open_sessions === 1 ? "idle" : `${a.open_sessions} sessions`}` : "Idle") :
  a.state === "off" ? "Not running" : "Unknown";

const day = (ms: number) => new Date(ms).toLocaleDateString([], { day: "numeric", month: "short" });

function Ring({ used }: { used: number }) {
  const share = Math.min(1, Math.max(0, used / 100));
  return (
    <svg viewBox="0 0 20 20" width="22" height="22" aria-hidden="true" className={`usage-ring${used >= 90 ? " high" : ""}`}>
      <circle cx="10" cy="10" r="7.5" className="ring-track" />
      <circle cx="10" cy="10" r="7.5" className="ring-fill" pathLength={1} strokeDasharray="1" strokeDashoffset={1 - share} />
    </svg>
  );
}

function Usage({ limit, now }: { limit: Limit; now: number }) {
  if (!limit.readable || !limit.windows.length) {
    return <div className="usage unknown muted small" title={limit.note}>{limit.limited ? "At its limit" : "Usage: can't be read"}</div>;
  }
  return (
    <div className="usage">
      {limit.windows.map(w => (
        <span key={w.label} className="usage-window" role="meter" aria-label={`${w.label} limit`}
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={stale(w, now) ? undefined : Math.round(w.used)}>
          <Ring used={stale(w, now) ? 0 : w.used} />
          <span>
            <b>{stale(w, now) ? "—" : `${Math.round(w.used)}%`}</b> <span className="muted">{w.label}</span>
            <span className="muted small block">
              {stale(w, now) ? "reset since; use it to refresh" : w.resets_at ? `resets ${until(w.resets_at, now)}` : ""}
            </span>
          </span>
        </span>
      ))}
    </div>
  );
}

/** What the island shows on the Agents tab: which agent, and whether its details are open. */
export interface AgentView {
  id: AgentId;
  detail: boolean; // its Agent page (the task, timer and steps) instead of its chat
}

/** The usage beside an agent's name: the fullest window that hasn't reset, "limit", or nothing. */
export function usageChip(a: Agent, now: number): string | null {
  if (a.limit.limited) return "limit";
  const live = a.limit.windows.filter(w => !stale(w, now));
  if (!live.length) return null;
  return `${Math.round(Math.max(...live.map(w => w.used)))}%`;
}

const COMPANY: Record<AgentId, string> = { claude: "Anthropic", codex: "OpenAI", antigravity: "Google" };

/** The Agents tab: a tab per agent (with its usage), and that agent's chat, or its Agent page. */
export function AgentsPage({ agents, chats, view, onView }: {
  agents: AgentsControl;
  chats: AgentChatsControl;
  view: AgentView;
  onView: (view: AgentView) => void;
}) {
  const now = useSeconds(Boolean(agents.working));
  const info = agents.info;
  if (!info) {
    return (
      <div className="agents empty">
        <p className="muted">{agents.reachable ? "Looking for your agents…" : "BB4 isn't answering, so the agents can't be read."}</p>
      </div>
    );
  }
  const agent = info.agents.find(a => a.id === view.id) ?? info.agents[0];
  return (
    <div className="agents">
      <div className="agent-tabs" role="tablist" aria-label="Agents">
        {info.order.map(id => {
          const a = info.agents.find(x => x.id === id)!;
          const chip = usageChip(a, now);
          return (
            <button key={id} role="tab" aria-selected={id === agent.id} className={`agent-tab${a.installed ? "" : " missing"}`}
              title={a.installed ? a.name : `${a.name} isn't on this PC`}
              aria-label={`${a.name}${chip ? `, ${chip === "limit" ? "at its limit" : `${chip} used`}` : ""}`}
              onClick={() => onView({ id, detail: false })}>
              <AgentMark id={id} size={16} spin={a.state === "working"} />
              <span>{shortName(a)}</span>
              {chip && <span className={`usage-chip${chip === "limit" ? " out" : parseInt(chip, 10) >= 90 ? " high" : ""}`}>{chip}</span>}
              {id === info.preferred && <span className="first-dot" title="BB4 uses this one first" />}
            </button>
          );
        })}
      </div>
      {view.detail
        ? <AgentPage agent={agent} agents={agents} now={now} onBack={() => onView({ id: agent.id, detail: false })} />
        : <AgentChatPage key={agent.id} agent={agent} agents={agents} chat={chats} now={now} onDetail={() => onView({ id: agent.id, detail: true })} />}
    </div>
  );
}

function AgentChatPage({ agent, agents, chat, now, onDetail }: {
  agent: Agent;
  agents: AgentsControl;
  chat: AgentChatsControl;
  now: number;
  onDetail: () => void;
}) {
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const c = chat.of(agent.id);
  const info = agents.info!;
  const busyNow = agent.state === "working" || agent.state === "waiting";
  const can = agent.installed && agent.chat?.available !== false;
  const next = c.next ? info.agents.find(a => a.id === c.next) : null;
  // A block body on purpose: Chromium's scrollIntoView returns a Promise (see ChatPage.tsx).
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: "end" });
  }, [c.messages.length, c.busy]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim() || c.busy) return;
    void chat.send(agent.id, text);
    setText("");
  };
  const askNext = () => {
    const last = [...c.messages].reverse().find(m => m.role === "user");
    if (next && last) void chat.send(next.id, last.content);
  };

  return (
    <div className="agent-chat">
      <div className="agent-bar">
        {busyNow ? (
          <button className="agent-working" onClick={onDetail} aria-label={`${agent.name} is working: see what it's doing`}>
            <span className="dot-spin" />
            <span className="ellipsis">{agent.state === "waiting" ? "Waiting for you" : phaseLine(agent.task?.steps ?? [])}
              {agent.task?.title ? <span className="muted"> · {agent.task.title}</span> : null}</span>
            {agent.task?.started_at && <span className="time">{elapsed(now - agent.task.started_at)}</span>}
          </button>
        ) : (
          <button className="link small agent-status" onClick={onDetail}>{stateWords(agent)}{agent.limit.limited ? " · at its limit" : ""}</button>
        )}
        <span className="agent-actions">
          {info.preferred !== agent.id && agent.installed && (
            <button className="link small" onClick={() => void agents.prefer(agent.id)} title="BB4 uses this one first, then the others">Use first</button>
          )}
          {c.messages.length > 0 && <button className="link small" onClick={() => chat.restart(agent.id)}>New chat</button>}
        </span>
      </div>

      {c.messages.length === 0 ? (
        <div className="chat-hello agent-hello">
          <AgentMark id={agent.id} size={40} spin={busyNow} />
          <h1>{can ? `Ask ${shortName(agent)}` : `${shortName(agent)} can't chat from here`}</h1>
          <p className="muted">
            {can ? `Goes to ${COMPANY[agent.id]}, like typing in its app. It can read but not change your files.`
              : agent.installed ? agent.chat?.note : `${agent.name} isn't installed on this PC.`}
          </p>
        </div>
      ) : (
        <div className="chat-log" aria-label={`Conversation with ${agent.name}`} role="log">
          {c.messages.map(m => (
            <div key={m.id} className={`bubble ${m.role}${m.role === "assistant" ? ` from-${agent.id}` : ""}`}>
              <span className="bubble-text">{m.content}</span>
            </div>
          ))}
          {c.busy && <div className="bubble assistant thinking" aria-label={`${agent.name} is thinking`}><i /><i /><i /></div>}
          <div ref={end} />
        </div>
      )}

      {c.error && (
        <p className="chat-note error-text" role="status">
          {c.error}
          {next && <> <button className="link" onClick={askNext}>Ask {shortName(next)} instead</button></>}
        </p>
      )}

      <form className="ask" onSubmit={submit}>
        <input
          aria-label={`Ask ${agent.name}`}
          placeholder={can ? `Ask ${shortName(agent)} something…` : "Not available here"}
          value={text}
          onChange={e => setText(e.target.value)}
          disabled={!can}
        />
        <button type="submit" className="round send" aria-label="Send" disabled={!can || !text.trim() || c.busy}>
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M6 11l6-6 6 6" /></svg>
        </button>
      </form>
    </div>
  );
}

/** One agent: the task, a big timer, where it is (Read / Edit / Test / Done) and its last actions. */
export function AgentPage({ agent, agents, now, onBack }: {
  agent: Agent;
  agents: AgentsControl;
  now: number;
  onBack: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const busyNow = agent.state === "working" || agent.state === "waiting";
  // a task that finished stays on its page, marked Done, until another one starts
  const justDone = !busyNow && agents.lastDone?.id === agent.id && Boolean(agents.lastDone.task);
  const task = busyNow ? agent.task : justDone ? agents.lastDone!.task : null;
  const phase = task ? phaseOf(task.steps, justDone) : -1;
  const next = agents.info ? nextAgent(agents.info, agent.id) : null;
  const copy = async () => {
    setCopied(await bridge().copyClip(handoff({ ...agent, task: task ?? agent.task }, next)));
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="agent-page">
      <div className="agent-head">
        <button className="back" onClick={onBack} aria-label="All agents">
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="m14 6-6 6 6 6" /></svg>
        </button>
        <AgentMark id={agent.id} size={28} spin={agent.state === "working"} />
        <div className="agent-text">
          <div className="title-line">{agent.name}</div>
          <div className="muted small">{task?.project ? `${task.project} · ` : ""}{stateWords(agent)}</div>
        </div>
        {busyNow && task?.started_at && <div className="agent-timer" aria-label="Working for">{elapsed(now - task.started_at)}</div>}
      </div>

      {task ? (
        <>
          <div className="agent-task" title={task.title}>{task.title}</div>
          <div className="agent-phase muted small">
            {agent.state === "waiting" ? "Waiting for your answer" : task.steps.length || justDone ? phaseLine(task.steps, justDone)
              : task.step_count ? `${task.step_count} steps so far (Antigravity doesn't say which)` : "Thinking"}
          </div>
          <ol className="phase-bar" aria-label="Progress">
            {PHASES.map((p, i) => (
              <li key={p} className={i < phase ? "done" : i === phase ? "now" : ""} aria-current={i === phase ? "step" : undefined}>
                <span className="bar" />
                <span className="small">{p}</span>
              </li>
            ))}
          </ol>
          <ul className="agent-steps">
            {task.steps.slice(-4).reverse().map((s, i) => (
              <li key={`${s.at}-${i}`} className={i === 0 && busyNow ? "current" : ""}>
                {i === 0 && busyNow ? <span className="dot-spin" aria-label="doing now" /> : (
                  <svg viewBox="0 0 24 24" width="14" height="14" aria-label="done" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
                )}
                <span className="ellipsis">{s.text}</span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="muted agent-quiet">
          {!agent.installed ? `${agent.name} isn't installed on this PC.` : "Not working on anything right now."}
        </p>
      )}

      <div className="agent-foot">
        <Usage limit={agent.limit} now={now} />
        <span className="agent-actions">
          {agent.installed && !agent.limit.readable && (
            <button className="link small" onClick={() => void agents.mark(agent.id, agent.marked_until ? null : 5)}>
              {agent.marked_until ? "It has room again" : "It's at its limit"}
            </button>
          )}
          {(agent.limit.limited || task) && next && (
            <button className="link small" onClick={() => void copy()} title={`A short note to paste into ${next.name}`}>
              {copied ? "Copied" : `Hand off to ${next.name}`}
            </button>
          )}
        </span>
      </div>
      {!agent.limit.readable && agent.installed && <p className="muted small agent-note">{agent.limit.note}</p>}
      {agent.limit.readable && agent.limit.as_of && (
        <p className="muted small agent-note">{agent.limit.note ? `${agent.limit.note} · ` : ""}numbers as of {day(agent.limit.as_of)}</p>
      )}
    </div>
  );
}

/** On the resting pill while an agent works: its mark and what it's doing; the time goes at the end. */
export function PillAgent({ agent }: { agent: Agent }) {
  return (
    <span className="pill-agent" role="status" aria-label={`${agent.name} is ${doing(agent).toLowerCase()}`}>
      <AgentMark id={agent.id} size={15} spin={agent.state === "working"} />
      <span key={doing(agent)} className="pill-agent-word">{doing(agent)}</span>
    </span>
  );
}

export function PillAgentTime({ agent }: { agent: Agent }) {
  const now = useSeconds(true);
  const start = agent.task?.started_at;
  return <span className="time pill-agent-time">{start ? elapsed(now - start) : "…"}</span>;
}

/** Home's Agents card: every agent in one place, what it's doing and its usage. A click opens it. */
export function HomeAgents({ agents, onOpen }: { agents: AgentsControl; onOpen: (id: AgentId, working: boolean) => void }) {
  const now = useSeconds(Boolean(agents.working));
  const list = agents.info?.agents.filter(a => a.installed) ?? [];
  return (
    <section className="card agents-card" aria-label="Agents">
      {list.length === 0 && <span className="muted small">{agents.info ? "No agents on this PC" : "Looking for agents…"}</span>}
      {list.map(a => {
        const busyNow = a.state === "working" || a.state === "waiting";
        const chip = usageChip(a, now);
        return (
          <button key={a.id} className={`agents-card-row${busyNow ? " busy" : ""}`} onClick={() => onOpen(a.id, busyNow)}
            aria-label={`${a.name}: ${stateWords(a)}`}>
            <AgentMark id={a.id} size={18} spin={a.state === "working"} />
            <span className="agent-text">
              <span className="title-line">{shortName(a)}</span>
              <span className="muted small ellipsis">
                {busyNow ? (a.state === "waiting" ? "Waiting for you" : doing(a)) : a.limit.limited ? "At its limit" : a.state === "off" ? "Not running" : "Idle"}
                {busyNow && a.task?.started_at ? ` · ${elapsed(now - a.task.started_at)}` : !busyNow && chip && chip !== "limit" ? ` · ${chip}` : ""}
              </span>
            </span>
          </button>
        );
      })}
    </section>
  );
}
