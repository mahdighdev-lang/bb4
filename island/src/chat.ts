// The Chat page's conversation with BB4: the island keeps its own chat ("Island") in BB4, so
// it also shows in BB4's chat list. Answers come from BB4's local model.
import { useCallback, useEffect, useRef, useState } from "react";
import { bridge } from "./bridge";

export interface ChatMessage {
  id: number;
  role: "user" | "assistant";
  content: string;
  created_at: string;
}

export const MAX_MESSAGE = 8000; // BB4's limit for one message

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

const KEY = "bb4-island-chat";

export interface ChatControl {
  messages: ChatMessage[];
  busy: boolean;
  error: string | null;
  send(text: string): Promise<ChatMessage | null>;
  /** Starts a new conversation (the old one stays in BB4). */
  restart(): void;
}

/** `onAnswer`: told about every answer (the island peeks with it when you're elsewhere). */
export function useChat(onAnswer: (answer: ChatMessage) => void): ChatControl {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const answered = useRef(onAnswer);
  answered.current = onAnswer;

  const savedId = () => {
    try {
      return Number(localStorage.getItem(KEY)) || null;
    } catch {
      return null;
    }
  };

  // Show the conversation so far.
  useEffect(() => {
    const id = savedId();
    if (!id) return;
    void bridge().api<{ messages: ChatMessage[] }>("GET", `/api/chats/${id}`).then(r => {
      if (r.ok && r.data) setMessages(r.data.messages);
    });
  }, []);

  const chatId = useCallback(async (fresh = false): Promise<number | null> => {
    const id = fresh ? null : savedId();
    if (id) return id;
    const r = await bridge().api<{ id: number }>("POST", "/api/chats", { title: "Island" });
    if (!r.ok || !r.data) return null;
    try {
      localStorage.setItem(KEY, String(r.data.id));
    } catch {
      /* a new chat next time */
    }
    return r.data.id;
  }, []);

  const send = useCallback(async (text: string) => {
    const content = text.trim().slice(0, MAX_MESSAGE);
    if (!content) return null;
    setError(null);
    setBusy(true);
    setMessages(m => [...m, { id: -Date.now(), role: "user", content, created_at: new Date().toISOString() }]);
    try {
      let id = await chatId();
      let r = id ? await bridge().api<ChatMessage>("POST", `/api/chats/${id}/messages`, { content }) : null;
      if (r && r.status === 404) { // the chat was deleted in BB4: start a new one
        id = await chatId(true);
        r = id ? await bridge().api<ChatMessage>("POST", `/api/chats/${id}/messages`, { content }) : null;
      }
      if (!r || !r.ok || !r.data) {
        const detail = (r?.data as { detail?: unknown } | null | undefined)?.detail;
        setError(typeof detail === "string" ? detail : r?.status === 0 || !r ? "BB4 isn't reachable" : "BB4 couldn't answer");
        return null;
      }
      const answer = r.data;
      setMessages(m => [...m, answer]);
      answered.current(answer);
      return answer;
    } finally {
      setBusy(false);
    }
  }, [chatId]);

  const restart = useCallback(() => {
    try {
      localStorage.removeItem(KEY);
    } catch {
      /* fine */
    }
    setMessages([]);
    setError(null);
  }, []);

  return { messages, busy, error, send, restart };
}
