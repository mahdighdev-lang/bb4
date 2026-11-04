// The Agents tab's information: what Claude Code, Codex and Antigravity are doing and how much of
// their limits is used. BB4's backend reads it from those apps' own files (backend/bb4/agents);
// here it is asked for every few seconds, faster while one is working or the tab is open.
import { useCallback, useEffect, useRef, useState } from "react";
import { bridge } from "./bridge";

export type AgentId = "claude" | "codex" | "antigravity";
export type StepKind = "read" | "edit" | "run" | "test" | "think" | "other";

export interface Step {
  kind: StepKind;
  text: string;      // "Edited bridge.ts"
  at: number | null; // ms since 1970
}

export interface Task {
  title: string;
  name: string;
  project: string;
  started_at: number | null;
  steps: Step[];
  step_count?: number | null; // Antigravity: how many steps, but not what they were
}

export interface LimitWindow {
  label: string;    // "5 hours", "Week", "30 days"
  used: number;     // percent
  resets_at: number | null;
}

export interface Limit {
  readable: boolean;
  windows: LimitWindow[];
  as_of: number | null;   // when these numbers were given
  limited: boolean;
  resets_at: number | null;
  note: string;
}

export interface Agent {
  id: AgentId;
  name: string;
  installed: boolean;
  state: "working" | "waiting" | "idle" | "off" | "unknown";
  task: Task | null;
  open_sessions: number;
  limit: Limit;
  marked_until: number | null;
  /** Can the island chat with it (through its own command-line tool)? */
  chat?: { available: boolean; note: string };
}

export interface AgentsInfo {
  agents: Agent[];
  order: AgentId[];
  preferred: AgentId;
  active: AgentId | null;    // the one to use now: the first in your order with room left
  working: AgentId | null;
}

export interface AgentsControl {
  info: AgentsInfo | null;
  reachable: boolean;
  working: Agent | null;
  /** The last one that finished, for a few seconds (the eyes turn blue). */
  finished: Agent | null;
  /** The last finished task (kept until another one finishes), for its Agent page. */
  lastDone: Agent | null;
  prefer(id: AgentId): Promise<void>;
  mark(id: AgentId, hours: number | null): Promise<void>;
}

export const FAST_MS = 2500;
export const SLOW_MS = 10_000;
export const FINISHED_MS = 4000;

const busy = (a: Agent | undefined | null) => a?.state === "working" || a?.state === "waiting";

/** The agent that was working before and now isn't: its task is done. */
export function justFinished(before: AgentsInfo | null, now: AgentsInfo): Agent | null {
  if (!before) return null;
  for (const old of before.agents) {
    const fresh = now.agents.find(a => a.id === old.id);
    if (busy(old) && fresh && !busy(fresh)) return { ...fresh, task: old.task };
  }
  return null;
}

/** What it is doing in one word, for the pill. */
export function doing(agent: Agent): string {
  if (agent.state === "waiting") return "Waiting";
  const last = agent.task?.steps.at(-1);
  switch (last?.kind) {
    case "read": return "Reading";
    case "edit": return "Editing";
    case "run": return "Running";
    case "test": return "Testing";
    default: return "Thinking";
  }
}

export const PHASES = ["Read", "Edit", "Test", "Done"] as const;
const PHASE_WORDS = ["Looking around", "Making changes", "Testing", "Done"];

/** Where the task is on the Read / Edit / Test / Done bar (0..3). */
export function phaseOf(steps: Step[], done = false): number {
  if (done) return 3;
  let phase = 0;
  for (const s of steps) {
    if (s.kind === "edit") phase = 1; // also a fix after a test run: back to making changes
    else if (s.kind === "test") phase = 2;
  }
  return phase;
}

export function phaseLine(steps: Step[], done = false): string {
  const p = phaseOf(steps, done);
  return p === 3 ? "Done" : `${PHASE_WORDS[p]} · step ${p + 1} of 4`;
}

/** "3:16", or "1:02:09" after an hour. */
export function elapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const two = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${two(m)}:${two(sec)}` : `${m}:${two(sec)}`;
}

/** "in 3 h", "in 2 d", "now". */
export function until(at: number, now: number): string {
  const min = Math.round((at - now) / 60_000);
  if (min <= 0) return "now";
  if (min < 60) return `in ${min} min`;
  if (min < 48 * 60) return `in ${Math.round(min / 60)} h`;
  return `in ${Math.round(min / 1440)} d`;
}

/** A window whose reset time has passed: its number is old (the app hasn't been used since). */
export const stale = (w: LimitWindow, now: number) => w.resets_at != null && w.resets_at <= now;

/** The next one to use when this one is out: the first after it in your order that has room. */
export function nextAgent(info: AgentsInfo, from: AgentId): Agent | null {
  const order = info.order.filter(id => id !== from);
  for (const id of order) {
    const a = info.agents.find(x => x.id === id);
    if (a && a.installed && !a.limit.limited) return a;
  }
  return null;
}

/** A short note to paste into the next agent, so it can carry on: the task, where, what was done. */
export function handoff(agent: Agent, to: Agent | null): string {
  const t = agent.task;
  const lines = [`Carrying on a task from ${agent.name}${to ? ` in ${to.name}` : ""}.`];
  if (t) {
    lines.push(`Task: ${t.title}`);
    if (t.project) lines.push(`Project folder: ${t.project}`);
    const done = t.steps.slice(-8).map(s => `- ${s.text}`);
    if (done.length) lines.push("Done so far:", ...done);
    lines.push(`It stopped while: ${phaseLine(t.steps)}.`);
  } else {
    lines.push("(No task was running; describe what you want to continue.)");
  }
  lines.push("Please look at the current state of the files first, then continue.");
  return lines.join("\n");
}

async function load(): Promise<AgentsInfo | null> {
  const r = await bridge().api<AgentsInfo>("GET", "/api/agents");
  return r.ok && r.data ? r.data : null;
}

/** `watching`: the Agents tab (or Home) is showing. `onDone`: a task just finished. */
export function useAgents(watching: boolean, onDone: (agent: Agent) => void): AgentsControl {
  const [info, setInfo] = useState<AgentsInfo | null>(null);
  const [reachable, setReachable] = useState(true);
  const [finished, setFinished] = useState<Agent | null>(null);
  const [lastDone, setLastDone] = useState<Agent | null>(null);
  const last = useRef<AgentsInfo | null>(null);
  const done = useRef(onDone);
  done.current = onDone;

  const take = useCallback((next: AgentsInfo | null) => {
    setReachable(next !== null);
    if (!next) return;
    const ended = justFinished(last.current, next);
    last.current = next;
    setInfo(next);
    if (ended) {
      setFinished(ended);
      setLastDone(ended);
      done.current(ended);
    }
  }, []);

  const fast = watching || Boolean(info?.working);
  useEffect(() => {
    let alive = true;
    const read = () => void load().then(next => { if (alive) take(next); });
    read();
    const t = setInterval(read, fast ? FAST_MS : SLOW_MS);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [fast, take]);

  useEffect(() => {
    if (!finished) return;
    const t = setTimeout(() => setFinished(null), FINISHED_MS);
    return () => clearTimeout(t);
  }, [finished]);

  const put = async (body: unknown) => {
    const r = await bridge().api<AgentsInfo>("PUT", "/api/agents/settings", body);
    if (r.ok && r.data) take(r.data);
  };

  const working = info?.agents.find(a => a.id === info.working) ?? null;
  return {
    info,
    reachable,
    working,
    finished,
    lastDone,
    prefer: id => put({ preferred: id }),
    mark: (id, hours) => put({ mark: { id, hours } }),
  };
}

// ---------- chatting with an agent (backend/bb4/agents/chat.py) ----------

export interface AgentMessage {
  id: number;
  role: "user" | "assistant";
  content: string;
}

export interface AgentChat {
  messages: AgentMessage[];
  busy: boolean;
  error: string | null;
  /** At its limit: the one to ask instead (BB4 found it has room). */
  next: AgentId | null;
}

export interface AgentChatsControl {
  of(id: AgentId): AgentChat;
  send(id: AgentId, text: string): Promise<string | null>; // the answer, or null
  /** Starts that agent's conversation afresh. */
  restart(id: AgentId): void;
}

const EMPTY: AgentChat = { messages: [], busy: false, error: null, next: null };
let ids = 0;

/** A short name for a tab or a sentence ("ChatGPT · Codex" → "Codex"). */
export const shortName = (a: { id: AgentId; name: string }) => (a.id === "codex" ? "Codex" : a.name);

/** One conversation per agent while the island runs (like Chat, they start fresh each time).
 *  `onAnswer`: an answer arrived (the island peeks with it when you're elsewhere). */
export function useAgentChats(onAnswer: (id: AgentId, answer: string) => void): AgentChatsControl {
  const [chats, setChats] = useState<Partial<Record<AgentId, AgentChat>>>({});
  const sessions = useRef<Partial<Record<AgentId, string | null>>>({});
  const answered = useRef(onAnswer);
  answered.current = onAnswer;
  const update = (id: AgentId, change: (c: AgentChat) => AgentChat) =>
    setChats(all => ({ ...all, [id]: change(all[id] ?? EMPTY) }));

  return {
    of: id => chats[id] ?? EMPTY,
    restart: id => {
      sessions.current[id] = null;
      update(id, () => EMPTY);
    },
    send: async (id, text) => {
      const content = text.trim();
      if (!content) return null;
      update(id, c => ({ ...c, busy: true, error: null, next: null,
        messages: [...c.messages, { id: ++ids, role: "user", content }] }));
      const r = await bridge().api<{ reply?: string; session?: string | null; detail?: string; next?: AgentId | null }>(
        "POST", `/api/agents/${id}/chat`, { content, session: sessions.current[id] ?? null });
      if (r.ok && r.data?.reply) {
        sessions.current[id] = r.data.session ?? sessions.current[id] ?? null;
        const reply = r.data.reply;
        update(id, c => ({ ...c, busy: false, messages: [...c.messages, { id: ++ids, role: "assistant", content: reply }] }));
        answered.current(id, reply);
        return reply;
      }
      const why = r.status === 0 ? "BB4 isn't answering." : r.data?.detail ?? "That didn't work.";
      update(id, c => ({ ...c, busy: false, error: why, next: r.data?.next ?? null }));
      return null;
    },
  };
}
