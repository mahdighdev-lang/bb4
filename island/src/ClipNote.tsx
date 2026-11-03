// The Clipboard page (your last copied texts, in memory only) and the Note page (one quick note,
// saved into BB4 as you type: backend/bb4/home/note.py).
import { useCallback, useEffect, useRef, useState } from "react";
import { type Clip, bridge } from "./bridge";

export function useClips(): Clip[] {
  const [clips, setClips] = useState<Clip[]>([]);
  useEffect(() => {
    void bridge().clips().then(setClips);
    return bridge().onClips(setClips);
  }, []);
  return clips;
}

export type NoteStatus = "loading" | "saved" | "saving" | "error";

export interface NoteControl {
  body: string;
  status: NoteStatus;
  edit(body: string): void;
  /** Adds a line at the end (e.g. a copied text) and saves. */
  append(text: string): void;
}

const SAVE_AFTER_MS = 700;

export function useNote(): NoteControl {
  const [body, setBody] = useState("");
  const [status, setStatus] = useState<NoteStatus>("loading");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef("");

  useEffect(() => {
    void bridge().api<{ body: string }>("GET", "/api/home/note").then(r => {
      if (r.ok && r.data) {
        latest.current = r.data.body;
        setBody(r.data.body);
        setStatus("saved");
      } else setStatus("error");
    });
    return () => clearTimeout(timer.current);
  }, []);

  const save = useCallback(async () => {
    const r = await bridge().api("PUT", "/api/home/note", { body: latest.current });
    setStatus(r.ok ? "saved" : "error");
  }, []);

  const edit = useCallback((next: string) => {
    latest.current = next;
    setBody(next);
    setStatus("saving");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), SAVE_AFTER_MS);
  }, [save]);

  return {
    body,
    status,
    edit,
    append: text => edit(latest.current.trim() ? `${latest.current.replace(/\s+$/, "")}\n${text}` : text),
  };
}

function ago(at: number, now: number): string {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  return `${Math.floor(s / 3600)} h ago`;
}

export function ClipboardPage({ clips, note }: { clips: Clip[]; note: NoteControl }) {
  const [copied, setCopied] = useState<string | null>(null);
  const now = Date.now();
  if (clips.length === 0) {
    return (
      <div className="clips empty-clips">
        <h1>Clipboard</h1>
        <p className="muted">
          Copy some text and it shows up here, your last {10}. Kept in memory only, never saved; passwords from
          password managers are skipped.
        </p>
      </div>
    );
  }
  return (
    <div className="clips">
      <div className="clips-head">
        <h1>Clipboard</h1>
        <button className="mood" onClick={() => void bridge().forgetClip()}>Clear all</button>
      </div>
      <ul className="clip-list" aria-label="Copied texts">
        {clips.map(c => (
          <li key={c.text + c.at} className="clip">
            <button
              className="clip-text"
              title="Copy again"
              onClick={() => {
                void bridge().copyClip(c.text);
                setCopied(c.text);
                setTimeout(() => setCopied(t => (t === c.text ? null : t)), 1200);
              }}
            >
              <span className="ellipsis">{c.text.replace(/\s+/g, " ").trim()}</span>
              <span className="muted small">{copied === c.text ? "Copied" : ago(c.at, now)}</span>
            </button>
            <button className="icon-button" aria-label="Add to note" title="Add to note" onClick={() => note.append(c.text)}>
              <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                <path d="M5 4h10l4 4v12H5z" /><path d="M12 10v6M9 13h6" />
              </svg>
            </button>
            <button className="icon-button" aria-label="Forget this" title="Forget this" onClick={() => void bridge().forgetClip(c.text)}>
              <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

const STATUS: Record<NoteStatus, string> = {
  loading: "Opening…",
  saving: "Saving…",
  saved: "Saved in BB4 (Inbox)",
  error: "Couldn't reach BB4; not saved yet",
};

export function NotePage({ note }: { note: NoteControl }) {
  return (
    <div className="note-page">
      <textarea
        aria-label="Quick note"
        placeholder="A quick note. It's saved into BB4 as you type, so BB4's search and chat can find it."
        value={note.body}
        disabled={note.status === "loading"}
        onChange={e => note.edit(e.target.value)}
        spellCheck
      />
      <span className={`muted small${note.status === "error" ? " error-text" : ""}`} role="status">{STATUS[note.status]}</span>
    </div>
  );
}
