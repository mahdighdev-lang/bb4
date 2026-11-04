import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api";
import type {
  Chat,
  ChatMessage,
  ChatSource,
  LLMStatus,
  Project,
  TtsStatus,
  VoiceStatus,
} from "../types";
import { micSupported, startRecording, type Recording } from "../voice/recorder";
import { stopTalking, talk, talkKind } from "../voice/talk";
import { ConfirmDialog } from "./ConfirmDialog";
import { Eyes } from "./Eyes";
import { RichText } from "./RichText";

interface Props {
  chatId: number | null;
  /** A new chat started from a project page is created inside that project. */
  newChatProjectId?: number | null;
  projects: Project[];
  onOpenChat: (id: number | null, projectId?: number) => void;
}

const message = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");
const isAbort = (e: unknown) => e instanceof DOMException && e.name === "AbortError";

/** Spoken phrases that end a voice conversation. */
const END_PHRASE = /^(stop|stop listening|end( the)? conversation|goodbye|that'?s all|cancel)[.!?\s]*$/i;
const MIN_AUDIO_BYTES = 1500; // anything smaller is silence/noise: don't transcribe
const MAX_QUIET_ROUNDS = 3;

const KIND_LABEL: Record<ChatSource["kind"], string> = {
  project: "project",
  note: "note",
  action: "next action",
  file: "file",
  web: "web",
  memory: "project memory",
  chat: "earlier chat",
};

const SUGGESTIONS = [
  "What's still open across my projects?",
  "Summarise where my projects stand",
  "What did we decide recently?",
];

type Phase = "listening" | "transcribing" | "thinking" | "speaking";
const PHASE_TEXT: Record<Phase, string> = {
  listening: "Listening… speak when you're ready",
  transcribing: "Transcribing…",
  thinking: "Thinking it over…",
  speaking: "Speaking…",
};

function micMessage(e: unknown): string {
  if (e instanceof DOMException && (e.name === "NotAllowedError" || e.name === "SecurityError"))
    return "Microphone access was blocked. Allow it in the browser's address bar and try again.";
  if (e instanceof DOMException && e.name === "NotFoundError")
    return "No microphone was found on this computer.";
  return message(e);
}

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

function Reply({
  msg,
  projects,
  reading,
  canRead,
  onRead,
  canRemember,
  onRemember,
}: {
  msg: ChatMessage;
  projects: Project[];
  reading: boolean;
  canRead: boolean;
  onRead: (msg: ChatMessage) => void;
  canRemember: boolean;
  onRemember: (msg: ChatMessage) => Promise<string>;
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
    } catch (e) {
      setStatus(message(e));
    } finally {
      setSaving(false);
    }
  };

  const copy = () => {
    const clip = navigator.clipboard;
    if (!clip) {
      setStatus("Copying isn't available in this browser.");
      return;
    }
    clip.writeText(msg.content).then(
      () => setStatus("Copied."),
      () => setStatus("Couldn't copy."),
    );
  };

  return (
    <div className="bubble reply">
      <span className="avatar" aria-hidden="true">
        <Eyes size={20} />
      </span>
      <div className="reply-body">
      <RichText text={msg.content} />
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
            {meta.mode === "code" ? " (coding model)" : ""}
          </p>
          {meta.truncated && (
            <p className="muted" role="note">
              This answer was cut off because it reached the model&apos;s length limit. Ask for
              one part at a time, or for a shorter version.
            </p>
          )}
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
      <div className="row meta reply-actions">
        <button className="link" onClick={copy}>
          Copy
        </button>
        {canRead && (
          <button className="link" onClick={() => onRead(msg)}>
            {reading ? "Stop reading" : "Read aloud"}
          </button>
        )}
        {canRemember && (
          <button
            className="link"
            onClick={() => void onRemember(msg).then((m) => setStatus(m))}
          >
            Remember this
          </button>
        )}
        {projects.length > 0 && (
          <>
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
          </>
        )}
        {status && <span role="status">{status}</span>}
      </div>
      </div>
    </div>
  );
}

export function ChatView({ chatId, newChatProjectId = null, projects, onOpenChat }: Props) {
  const [chats, setChats] = useState<Chat[]>([]);
  const [scope, setScope] = useState<"all" | "general" | number>("all");
  const [memoryText, setMemoryText] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [useWeb, setUseWeb] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Voice
  const [voice, setVoice] = useState<VoiceStatus | null>(null);
  const [tts, setTts] = useState<TtsStatus | null>(null);
  const [llm, setLlm] = useState<LLMStatus | null>(null);
  const [webSources, setWebSources] = useState<string[]>([]); // names a web lookup would use
  const [dictation, setDictation] = useState<"idle" | "recording" | "transcribing">("idle");
  const [phase, setPhase] = useState<Phase | null>(null); // non-null = voice conversation
  const [readingId, setReadingId] = useState<number | null>(null);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);

  const controller = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const justCreated = useRef<number | null>(null);
  const activeChat = useRef<number | null>(chatId);
  const recording = useRef<Recording | null>(null);
  const conversing = useRef(false);
  const sttController = useRef<AbortController | null>(null);

  const canListen = micSupported() && voice?.available === true;
  const canSpeak = talkKind(tts) !== "none";

  // Which project this conversation belongs to (null = General).
  const current = chats.find((c) => c.id === chatId) ?? null;
  const projectId: number | null =
    chatId === null ? newChatProjectId : (current?.project_id ?? null);
  const project = projects.find((p) => p.id === projectId) ?? null;
  const visibleChats = chats.filter((c) =>
    scope === "all" ? true : scope === "general" ? c.project_id === null : c.project_id === scope,
  );

  useEffect(() => {
    activeChat.current = chatId;
  }, [chatId]);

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

  // Show the project's memory (read-only) inside its chats.
  useEffect(() => {
    if (projectId === null) {
      setMemoryText("");
      return;
    }
    let cancelled = false;
    api
      .getMemory(projectId)
      .then((m) => !cancelled && setMemoryText(m.content))
      .catch(() => !cancelled && setMemoryText(""));
    return () => {
      cancelled = true;
    };
  }, [projectId, messages.length]);

  useEffect(() => {
    api.voiceStatus().then(setVoice).catch(() => setVoice(null));
    api.ttsStatus().then(setTts).catch(() => setTts(null));
    api
      .llmStatus()
      .then(setLlm)
      .catch(() => setLlm(null));
    api
      .webStatus()
      .then((s) => setWebSources(s.providers))
      .catch(() => setWebSources([]));
  }, []);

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

  // Leaving the screen stops everything: requests, the microphone, and speech.
  useEffect(
    () => () => {
      conversing.current = false;
      controller.current?.abort();
      sttController.current?.abort();
      recording.current?.cancel();
      stopTalking();
    },
    [],
  );
  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: "end" });
  }, [messages, pending]);

  /** One chat turn. Returns the reply, or null if it failed / was cancelled. */
  const sendText = async (text: string, web: boolean, fromBox: boolean): Promise<ChatMessage | null> => {
    const clean = text.trim();
    if (!clean) return null;
    const ctl = new AbortController();
    controller.current = ctl;
    setPending(clean);
    setError(null);
    try {
      let id = activeChat.current;
      if (id === null) {
        const created = await api.createChat(newChatProjectId);
        id = created.id;
        activeChat.current = id;
        justCreated.current = id;
        onOpenChat(id);
      }
      const reply = await api.sendMessage(id, clean, web, ctl.signal);
      setMessages((m) => [
        ...m,
        {
          id: -Date.now(), conversation_id: id!, role: "user", content: clean,
          meta: null, created_at: new Date().toISOString(),
        },
        reply,
      ]);
      if (fromBox) {
        setInput("");
        setUseWeb(false); // web access is per message, never sticky
      }
      void refreshList();
      return reply;
    } catch (e) {
      if (!isAbort(e)) setError(message(e)); // typed text is kept so nothing is lost
      return null;
    } finally {
      setPending(null);
    }
  };

  const send = () => {
    if (!input.trim() || pending || phase) return;
    void sendText(input, useWeb, true);
  };

  // --- project helpers ---------------------------------------------------------
  const remember = async (msg: ChatMessage): Promise<string> => {
    if (projectId === null) return "";
    try {
      await api.rememberLine(projectId, msg.content);
      setMemoryText((await api.getMemory(projectId)).content);
      return "Added to project memory.";
    } catch (e) {
      return message(e);
    }
  };

  const moveTo = async (value: string) => {
    if (chatId === null) return;
    try {
      await api.moveChat(chatId, value === "" ? null : Number(value));
      await refreshList();
    } catch (e) {
      setError(message(e));
    }
  };

  // --- reading aloud --------------------------------------------------------
  const read = (msg: ChatMessage) => {
    if (readingId === msg.id) {
      stopTalking();
      setReadingId(null);
      return;
    }
    const { started, done } = talk(msg.content, tts);
    if (!started) {
      setVoiceNote("No offline voice was found on this computer, so BB4 can't read aloud.");
      return;
    }
    setReadingId(msg.id);
    void done.then((problem) => {
      if (problem) setVoiceNote(problem);
      setReadingId((cur) => (cur === msg.id ? null : cur));
    });
  };

  // --- dictation: speak into the message box ----------------------------------
  const transcribeInto = async (blob: Blob): Promise<string | null> => {
    if (blob.size < MIN_AUDIO_BYTES) return "";
    const ctl = new AbortController();
    sttController.current = ctl;
    try {
      return (await api.transcribe(blob, ctl.signal)).text.trim();
    } catch (e) {
      if (!isAbort(e)) setError(message(e));
      return null;
    }
  };

  // Independent of React state, so the auto-stop callback can't see a stale value.
  const stopDictation = async () => {
    const rec = recording.current;
    if (!rec) return;
    recording.current = null;
    setDictation("transcribing");
    const blob = await rec.stop();
    const text = await transcribeInto(blob);
    setDictation("idle");
    if (text) {
      setInput((cur) => (cur.trim() ? `${cur.trim()} ${text}` : text));
      inputRef.current?.focus();
    } else if (text === "") {
      setVoiceNote("I didn't catch anything. Try again a little closer to the microphone.");
    }
  };

  const toggleDictation = async () => {
    if (dictation === "recording") return stopDictation();
    if (dictation !== "idle") return;
    setVoiceNote(null);
    setError(null);
    try {
      recording.current = await startRecording({
        maxMs: 60_000,
        onAutoStop: () => void stopDictation(), // the 60 s cap
      });
      setDictation("recording");
    } catch (e) {
      setError(micMessage(e));
    }
  };

  // --- hands-free conversation (half-duplex: it never listens while it talks) ----
  const listenOnce = (): Promise<string | null> =>
    new Promise((resolve) => {
      let settled = false;
      const finish = async (rec: Recording) => {
        if (settled) return;
        settled = true;
        const blob = await rec.stop();
        recording.current = null;
        if (!conversing.current) return resolve(null);
        setPhase("transcribing");
        resolve(await transcribeInto(blob));
      };
      startRecording({
        maxMs: 30_000,
        autoStop: { silenceMs: 1300, noSpeechMs: 8000 },
        onAutoStop: () => recording.current && void finish(recording.current),
      })
        .then((rec) => {
          recording.current = rec;
          if (!conversing.current) {
            rec.cancel();
            settled = true;
            resolve(null);
          }
        })
        .catch((e: unknown) => {
          setError(micMessage(e));
          settled = true;
          resolve(null);
        });
    });

  const endConversation = (note?: string) => {
    conversing.current = false;
    recording.current?.cancel();
    recording.current = null;
    sttController.current?.abort();
    controller.current?.abort();
    stopTalking();
    setPhase(null);
    if (note) setVoiceNote(note);
  };

  const startConversation = async () => {
    if (conversing.current) return;
    if (!canSpeak) {
      // Without an offline voice the answers couldn't be heard; say so up front.
      setVoiceNote(
        "No offline voice was found on this computer, so a spoken conversation isn't possible. " +
          "You can still use Speak to dictate messages.",
      );
      return;
    }
    conversing.current = true;
    setError(null);
    setVoiceNote(null);
    let quiet = 0;
    while (conversing.current) {
      setPhase("listening");
      const text = await listenOnce();
      if (!conversing.current) break;
      if (text === null) {
        endConversation();
        break;
      }
      if (!text) {
        quiet += 1;
        if (quiet >= MAX_QUIET_ROUNDS) {
          endConversation("I didn't hear anything for a while, so I stopped listening.");
          break;
        }
        continue;
      }
      quiet = 0;
      if (END_PHRASE.test(text)) {
        endConversation("Voice conversation ended.");
        break;
      }
      setPhase("thinking");
      // Web search stays off in hands-free mode: it is a per-message, visible choice.
      const reply = await sendText(text, false, false);
      if (!reply || !conversing.current) {
        endConversation();
        break;
      }
      setPhase("speaking");
      const problem = await talk(reply.content, tts).done;
      if (problem && conversing.current) {
        endConversation(`Voice conversation ended: ${problem}`);
        break;
      }
    }
    setPhase(null);
  };

  const modelName = [...messages].reverse().find((m) => m.meta)?.meta?.model;
  const busy = pending !== null || phase !== null;

  return (
    <main className="chat">
      <aside className="chat-list" aria-label="Conversations">
        <label className="visually-hidden" htmlFor="chat-scope">
          Show chats from
        </label>
        <select
          id="chat-scope"
          value={String(scope)}
          onChange={(e) => {
            const v = e.target.value;
            setScope(v === "all" || v === "general" ? v : Number(v));
          }}
        >
          <option value="all">All chats</option>
          <option value="general">General</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <button
          onClick={() =>
            typeof scope === "number" ? onOpenChat(null, scope) : onOpenChat(null)
          }
          disabled={phase !== null}
        >
          {typeof scope === "number" ? "New chat in this project" : "New chat"}
        </button>
        <ul>
          {visibleChats.map((c) => (
            <li key={c.id}>
              <button
                className={c.id === chatId ? "project selected" : "project"}
                aria-current={c.id === chatId ? "page" : undefined}
                disabled={phase !== null}
                onClick={() => onOpenChat(c.id)}
              >
                <span>{c.title}</span>
                {c.project_id !== null && scope === "all" && (
                  <span className="badge">
                    {projects.find((p) => p.id === c.project_id)?.name ?? "project"}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
        {visibleChats.length === 0 && (
          <p className="muted">Your conversations will show up here.</p>
        )}
      </aside>

      <section className="chat-thread" aria-label="Conversation">
        <div className="row chat-header">
          {project ? (
            <span>
              Project: <a href={`#/projects/${project.id}`}>{project.name}</a>
            </span>
          ) : (
            <span className="muted">General chat (not tied to a project)</span>
          )}
          <span className="spacer" />
          {llm && llm.installed_models.length > 1 && (
            <label>
              <span className="visually-hidden">Answering model</span>
              <select
                aria-label="Answering model"
                value={llm.model}
                disabled={busy}
                onChange={(e) =>
                  void api
                    .chooseModel(e.target.value)
                    .then(setLlm)
                    .catch((err: unknown) => setError(message(err)))
                }
              >
                {llm.installed_models.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </label>
          )}
          {chatId !== null && (
            <label>
              <span className="visually-hidden">Move this chat to</span>
              <select
                aria-label="Move this chat to"
                value={projectId ?? ""}
                disabled={phase !== null || pending !== null}
                onChange={(e) => void moveTo(e.target.value)}
              >
                <option value="">General</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {chatId !== null && (
            <button className="link" onClick={() => setConfirmDelete(true)} disabled={phase !== null}>
              Delete this chat…
            </button>
          )}
        </div>
        {project && (
          <details className="ai-sources">
            <summary>
              Project memory{memoryText ? "" : " (empty)"}
            </summary>
            <p className="note-body">
              {memoryText || "Nothing saved yet. Use “Remember this” on an answer, or edit it on the project page."}
            </p>
            <a href={`#/projects/${project.id}`}>Edit on the project page</a>
          </details>
        )}

        <div className="messages" role="log" aria-live="polite">
          <div className="thread-col">
          {messages.length === 0 && !pending && (
            <div className="empty chat-empty">
              <span className="hello-eyes" aria-hidden="true">
                <Eyes size={36} />
              </span>
              <h2>{project ? `Working on ${project.name}` : "How can I help?"}</h2>
              <p>
                Ask me about your projects, notes and shared folders. For example:
                <em> “What's still open on the telescope?”</em>
              </p>
              <p className="muted">
                Everything runs on your computer. The web is only used if you switch it on for a
                message.
              </p>
              <div className="suggestions" aria-label="Suggested questions">
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => {
                      setInput(s);
                      inputRef.current?.focus();
                    }}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}
          {messages.map((m) =>
            m.role === "user" ? (
              <div key={m.id} className="bubble user">
                <p className="note-body">{m.content}</p>
              </div>
            ) : (
              <Reply
                key={m.id}
                msg={m}
                projects={projects}
                reading={readingId === m.id}
                canRead={canSpeak}
                onRead={read}
                canRemember={projectId !== null}
                onRemember={remember}
              />
            ),
          )}
          {pending && (
            <>
              <div className="bubble user">
                <p className="note-body">{pending}</p>
              </div>
              <div className="bubble reply">
                <span className="avatar thinking" aria-hidden="true">
                  <Eyes size={20} />
                </span>
                <div className="reply-body">
                  <span role="status" className="muted">
                    Thinking it over… {seconds}s
                  </span>{" "}
                  {phase === null && (
                    <button className="link" onClick={() => controller.current?.abort()}>
                      Cancel
                    </button>
                  )}
                </div>
              </div>
            </>
          )}
          <div ref={endRef} />
          </div>
        </div>

        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}

        {phase !== null && (
          <div className="voice-panel" role="group" aria-label="Voice conversation">
            <span role="status">{PHASE_TEXT[phase]}</span>
            <span className="muted">
              Say &ldquo;stop&rdquo; to end. Web search is off during voice conversations.
            </span>
            <button className="danger" onClick={() => endConversation("Voice conversation ended.")}>
              End conversation
            </button>
          </div>
        )}

        <form
          className="composer"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <div className="composer-box">
          <textarea
            ref={inputRef}
            aria-label="Message"
            placeholder="Ask about your projects, notes or files…"
            value={input}
            rows={2}
            maxLength={4000}
            disabled={busy || dictation !== "idle"}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
          />
          <div className="row">
            <label className="web-toggle">
              <input
                type="checkbox"
                checked={useWeb}
                onChange={(e) => setUseWeb(e.target.checked)}
                disabled={busy}
              />{" "}
              Search the web for this message
            </label>
            <span className="spacer" />
            <button
              type="button"
              onClick={() => void toggleDictation()}
              disabled={!canListen || busy || dictation === "transcribing"}
              aria-pressed={dictation === "recording"}
              title={canListen ? undefined : "Voice input isn't set up"}
            >
              {dictation === "recording"
                ? "Stop recording"
                : dictation === "transcribing"
                  ? "Transcribing…"
                  : "Speak"}
            </button>
            <button
              type="button"
              onClick={() => void startConversation()}
              disabled={!canListen || busy || dictation !== "idle"}
            >
              Voice conversation
            </button>
            <button type="submit" disabled={!input.trim() || busy || dictation !== "idle"}>
              Send
            </button>
          </div>
          </div>
          <div className="composer-hints">
          {dictation === "recording" && (
            <p className="muted" role="status">
              Recording… click Stop recording when you&apos;re done. The text will appear in the
              box for you to check before sending.
            </p>
          )}
          {voice && !voice.available && (
            <p className="muted">
              Voice input isn&apos;t set up yet{voice.error ? `: ${voice.error}` : "."}
            </p>
          )}
          {voice?.available && !micSupported() && (
            <p className="muted">This browser can&apos;t use a microphone here.</p>
          )}
          {voiceNote && (
            <p className="muted" role="note">
              {voiceNote}
            </p>
          )}
          {useWeb && (
            <p className="muted">
              Only a few keywords from your message are sent to{" "}
              {webSources.length > 0 ? webSources.join(" and ") : "Wikipedia and DuckDuckGo"}. Your
              notes and files are never sent.
            </p>
          )}
          {canListen && (
            <p className="muted">
              Your voice is turned into text on this computer; the audio is never saved or sent
              anywhere.
            </p>
          )}
          {modelName && (
            <p className="muted">
              Answers by {modelName}, a small model on this computer. It can be wrong; check the
              sources.
            </p>
          )}
          </div>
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
