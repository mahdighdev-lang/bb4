import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api";
import type { Chat, ChatMessage, ChatSource, Project } from "../types";
import { ConfirmDialog } from "./ConfirmDialog";

interface Props {
  chatId: number | null;
  projects: Project[];
  onOpenChat: (id: number | null) => void;
}

const message = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");
const isAbort = (e: unknown) => e instanceof DOMException && e.name === "AbortError";

const KIND_LABEL: Record<ChatSource["kind"], string> = {
  project: "project",
  note: "note",
  action: "next action",
  file: "file",
  web: "web",
};

function SourceList({ sources, cited }: { sources: ChatSource[]; cited: number[] }) {
  if (sources.length === 0) return null;
  const withheld = sources.filter((s) => s.withheld).length;
  const used = sources.length - withheld;
  return (
    <details className="ai-sources">
      <summary>
        Based on {used} source(s)
        {cited.length > 0 ? `, ${cited.length} cited` : ""}
        {withheld > 0 ? ` · ${withheld} left out` : ""}
      </summary>
      {withheld > 0 && (
        <p className="muted" role="note">
          {withheld} source(s) were left out because they read like instructions to an AI.
          They&apos;re still in your data; BB4 just didn&apos;t pass them to the model.
        </p>
      )}
      <ol>
        {sources.map((s) => (
          <li
            key={s.n}
            value={s.n}
            className={cited.includes(s.n) ? "cited" : s.withheld ? "withheld" : undefined}
          >
            <em>{KIND_LABEL[s.kind]}</em>{" "}
            {s.kind === "web" && s.url ? (
              <a href={s.url} target="_blank" rel="noopener noreferrer">
                {s.label}
              </a>
            ) : s.project_id !== null && s.kind !== "file" ? (
              <a href={`#/projects/${s.project_id}`}>{s.label}</a>
            ) : (
              s.label
            )}
            {s.withheld && <span className="muted"> · left out</span>}
            {s.kind === "file" && s.path && <div className="path">{s.path}</div>}
          </li>
        ))}
      </ol>
    </details>
  );
}

function Assistant({
  msg,
  projects,
  onSaved,
}: {
  msg: ChatMessage;
  projects: Project[];
  onSaved: (text: string) => void;
}) {
  const [target, setTarget] = useState<number | "">("");
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const meta = msg.meta;

  const save = async () => {
    if (target === "") return;
    setSaving(true);
    try {
      await api.addNote(target, msg.content);
      const name = projects.find((p) => p.id === target)?.name ?? "the project";
      setStatus(`Saved as a note in ${name}.`);
      onSaved(name);
    } catch (e) {
      setStatus(message(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bubble reply">
      <p className="note-body">{msg.content}</p>
      {meta && (
        <>
          <p className="muted">
            {meta.grounded
              ? meta.sources.some((s) => s.kind !== "web")
                ? "From your projects and files"
                : "From the web only"
              : "No matching records, so this comes from general knowledge and may be off"}
            {meta.web.used && meta.sources.some((s) => s.kind !== "web") ? " + the web" : ""}
            {" · "}
            {meta.model}
          </p>
          {meta.web.requested && meta.web.query && (
            <p className="muted">Searched the web for: “{meta.web.query}”</p>
          )}
          {meta.web.errors.map((e) => (
            <p key={e} className="muted" role="note">
              Web search note: {e}
            </p>
          ))}
          <SourceList sources={meta.sources} cited={meta.cited} />
        </>
      )}
      {projects.length > 0 && (
        <div className="row meta">
          <label>
            <span className="visually-hidden">Save this answer as a note in</span>
            <select
              aria-label="Save as a note in project"
              value={target}
              onChange={(e) => setTarget(e.target.value === "" ? "" : Number(e.target.value))}
            >
              <option value="">Save as a note in…</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <button className="link" disabled={target === "" || saving} onClick={() => void save()}>
            Save
          </button>
          {status && <span role="status">{status}</span>}
        </div>
      )}
    </div>
  );
}

export function ChatView({ chatId, projects, onOpenChat }: Props) {
  const [chats, setChats] = useState<Chat[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [useWeb, setUseWeb] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  // The chat we just created ourselves: skip re-fetching it (would flash empty).
  const justCreated = useRef<number | null>(null);

  // A failing list is already reported by the app-level banner; don't repeat it.
  const refreshList = useCallback(async () => {
    try {
      setChats(await api.listChats());
    } catch {
      /* keep the previous list */
    }
  }, []);

  useEffect(() => {
    void refreshList();
  }, [refreshList]);

  useEffect(() => {
    if (chatId === null) {
      setMessages([]);
      return;
    }
    if (justCreated.current === chatId) {
      justCreated.current = null;
      return;
    }
    let cancelled = false;
    api
      .getChat(chatId)
      .then((d) => !cancelled && setMessages(d.messages))
      .catch((e: unknown) => !cancelled && setError(message(e)));
    return () => {
      cancelled = true;
    };
  }, [chatId]);

  useEffect(() => {
    if (!pending) return;
    setSeconds(0);
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [pending]);

  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: "end" });
  }, [messages, pending]);

  const send = async () => {
    const text = input.trim();
    if (!text || pending) return;
    const ctl = new AbortController();
    controller.current = ctl;
    const web = useWeb;
    setPending(text);
    setError(null);
    try {
      let id = chatId;
      if (id === null) {
        const created = await api.createChat();
        id = created.id;
        justCreated.current = id;
        onOpenChat(id);
      }
      const reply = await api.sendMessage(id, text, web, ctl.signal);
      setMessages((m) => [
        ...m,
        {
          id: -Date.now(), conversation_id: id!, role: "user", content: text,
          meta: null, created_at: new Date().toISOString(),
        },
        reply,
      ]);
      setInput("");
      setUseWeb(false); // web access is per message, never sticky
      void refreshList();
    } catch (e) {
      if (!isAbort(e)) setError(message(e)); // input is kept so nothing is lost
    } finally {
      setPending(null);
    }
  };

  const modelName = [...messages].reverse().find((m) => m.meta)?.meta?.model;

  return (
    <main className="chat">
      <aside className="chat-list" aria-label="Conversations">
        <button onClick={() => onOpenChat(null)}>New chat</button>
        <ul>
          {chats.map((c) => (
            <li key={c.id}>
              <button
                className={c.id === chatId ? "project selected" : "project"}
                aria-current={c.id === chatId ? "page" : undefined}
                onClick={() => onOpenChat(c.id)}
              >
                <span>{c.title}</span>
              </button>
            </li>
          ))}
        </ul>
        {chats.length === 0 && <p className="muted">Your conversations will show up here.</p>}
      </aside>

      <section className="chat-thread" aria-label="Conversation">
        {chatId !== null && (
          <div className="row">
            <span className="spacer" />
            <button className="link" onClick={() => setConfirmDelete(true)}>
              Delete this chat…
            </button>
          </div>
        )}

        <div className="messages" role="log" aria-live="polite">
          {messages.length === 0 && !pending && (
            <div className="empty chat-empty">
              <p>
                Ask me about your projects, notes and shared folders. For example:
                <em> “What's still open on the telescope?”</em>
              </p>
              <p className="muted">
                Everything runs on your computer. The web is only used if you switch it on for a
                message.
              </p>
            </div>
          )}
          {messages.map((m) =>
            m.role === "user" ? (
              <div key={m.id} className="bubble user">
                <p className="note-body">{m.content}</p>
              </div>
            ) : (
              <Assistant key={m.id} msg={m} projects={projects} onSaved={() => undefined} />
            ),
          )}
          {pending && (
            <>
              <div className="bubble user">
                <p className="note-body">{pending}</p>
              </div>
              <div className="bubble reply">
                <span role="status" className="muted">
                  Thinking it over… {seconds}s
                </span>{" "}
                <button className="link" onClick={() => controller.current?.abort()}>
                  Cancel
                </button>
              </div>
            </>
          )}
          <div ref={endRef} />
        </div>

        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}

        <form
          className="composer"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <textarea
            aria-label="Message"
            placeholder="Ask about your projects, notes or files…"
            value={input}
            rows={2}
            maxLength={4000}
            disabled={pending !== null}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
          />
          <div className="row">
            <label className="web-toggle">
              <input
                type="checkbox"
                checked={useWeb}
                onChange={(e) => setUseWeb(e.target.checked)}
                disabled={pending !== null}
              />{" "}
              Search the web for this message
            </label>
            <span className="spacer" />
            <button type="submit" disabled={!input.trim() || pending !== null}>
              Send
            </button>
          </div>
          {useWeb && (
            <p className="muted">
              Only a few keywords from your message are sent to Wikipedia and DuckDuckGo. Your
              notes and files are never sent.
            </p>
          )}
          {modelName && <p className="muted">Answers by {modelName}, a small model on this computer. It can be wrong; check the sources.</p>}
        </form>
      </section>

      {confirmDelete && chatId !== null && (
        <ConfirmDialog
          title="Delete this chat?"
          message="The conversation and its messages will be removed. Your projects, notes and files are not affected."
          confirmLabel="Delete chat"
          onCancel={() => setConfirmDelete(false)}
          onConfirm={async () => {
            setConfirmDelete(false);
            try {
              await api.deleteChat(chatId);
              onOpenChat(null);
              await refreshList();
            } catch (e) {
              setError(message(e));
            }
          }}
        />
      )}
    </main>
  );
}
