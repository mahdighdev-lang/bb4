// The Chat page's conversation. In BB4 Agents the answers come from your coding agents (Claude,
// Codex), never from a local model.
import { useCallback, useRef, useState } from "react";
import type { AgentId } from "./agents";
import { bridge } from "./bridge";

export interface ChatMessage {
  id: number;
  role: "user" | "assistant";
  content: string;
  created_at: string;
  agent?: AgentId; // the agent that wrote this answer
  skipped?: { agent: AgentId; why: string }[]; // agents passed over for it (at a limit, signed out...)
}

export const MAX_MESSAGE = 8000; // the most one message can be

/** Things BB4 can do with what you copied last. */
export const QUICK_ACTIONS = [
  { id: "explain", label: "Explain", prompt: (t: string) => `Explain this simply:\n\n${t}` },
  {
    id: "spelling",
    label: "Check my spelling",
    prompt: (t: string) => `Check the spelling and grammar of this text. Give the corrected text first, then list what you changed:\n\n${t}`,
  },
  {
    id: "translate",
    label: "Translate",
    prompt: (t: string) => `Translate this into English. If it is already in English, translate it into Persian:\n\n${t}`,
  },
  { id: "summarize", label: "Summarize", prompt: (t: string) => `Summarize this in a few short bullet points:\n\n${t}` },
] as const;

/** A quick action's message for a copied text, kept within BB4's limit. */
export function quickPrompt(action: (typeof QUICK_ACTIONS)[number], copied: string): string {
  const room = MAX_MESSAGE - action.prompt("").length - 20;
  const text = copied.length > room ? `${copied.slice(0, room)}\n[…cut]` : copied;
  return action.prompt(text);
}

export interface ChatControl {
  messages: ChatMessage[];
  busy: boolean;
  error: string | null;
  send(text: string): Promise<ChatMessage | null>;
  /** Starts a new conversation with every agent. */
  restart(): void;
}

interface AutoReply {
  agent: AgentId;
  reply: string;
  session: string | null;
  skipped: { agent: AgentId; why: string }[];
}

let ids = 0;

/** BB4 Agents: the Chat tab asks your coding agents (backend POST /api/agents/chat), the first in
 *  your order that has room, and the next one when it's at its limit. Each answer carries the
 *  agent that wrote it. Like BB4's own chat, it starts fresh each time the island starts.
 *  `onAnswer`: told about every answer (the island peeks with it when you're elsewhere). */
export function useChat(onAnswer: (answer: ChatMessage) => void): ChatControl {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const answered = useRef(onAnswer);
  answered.current = onAnswer;
  const sessions = useRef<Partial<Record<AgentId, string>>>({}); // each agent's conversation so far

  const send = useCallback(async (text: string) => {
    const content = text.trim().slice(0, MAX_MESSAGE);
    if (!content) return null;
    setError(null);
    setBusy(true);
    setMessages(m => [...m, { id: ++ids, role: "user", content, created_at: new Date().toISOString() }]);
    try {
      const r = await bridge().api<AutoReply & { detail?: string }>("POST", "/api/agents/chat", { content, sessions: sessions.current });
      if (!r.ok || !r.data?.reply) {
        setError(r.status === 0 ? "BB4 isn't reachable" : r.data?.detail ?? "No agent could answer");
        return null;
      }
      const { agent, reply, session } = r.data;
      if (session) sessions.current = { ...sessions.current, [agent]: session };
      const answer: ChatMessage = { id: ++ids, role: "assistant", content: reply, created_at: new Date().toISOString(), agent,
        skipped: r.data.skipped?.length ? r.data.skipped : undefined };
      setMessages(m => [...m, answer]);
      answered.current(answer);
      return answer;
    } finally {
      setBusy(false);
    }
  }, []);

  const restart = useCallback(() => {
    sessions.current = {};
    setMessages([]);
    setError(null);
  }, []);

  return { messages, busy, error, send, restart };
}
