// The Clipboard page (your last copied texts, in memory only) and the Note page (one quick note,
// saved into BB4 as you type: backend/bb4/home/note.py).
import type React from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { type Clip, bridge } from "./bridge";
import { whileDialog } from "./dialogs";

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

export interface Pin {
  id: number;
  text: string;
  created_at: string;
}

export interface PinControl {
  pins: Pin[];
  pin(text: string): void;
  unpin(id: number): void;
}

/** Pinned texts, kept in BB4 until unpinned (backend/bb4/home/pins.py). */
export function usePins(): PinControl {
  const [pins, setPins] = useState<Pin[]>([]);
  const reload = useCallback(() => {
    void bridge().api<Pin[]>("GET", "/api/home/pins").then(r => r.ok && r.data && setPins(r.data));
  }, []);
  useEffect(reload, [reload]);
  return {
    pins,
    pin: text => void bridge().api("POST", "/api/home/pins", { text }).then(reload),
    unpin: id => {
      setPins(p => p.filter(x => x.id !== id));
      void bridge().api("DELETE", `/api/home/pins/${id}`).then(reload);
    },
  };
}

const icons = {
  note: <><path d="M5 4h10l4 4v12H5z" /><path d="M12 10v6M9 13h6" /></>,
  pin: <><path d="M9 4h6l-1 6 3 3H7l3-3z" /><path d="M12 13v7" /></>,
  close: <path d="M6 6l12 12M18 6 6 18" />,
};
const Icon = ({ name }: { name: keyof typeof icons }) => (
  <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    {icons[name]}
  </svg>
);

/** One text in the list: click to copy it again; then its buttons. */
function Row({ text, when, pinned, copied, onCopy, children }: {
  text: string;
  when: string;
  pinned?: boolean;
  copied: boolean;
  onCopy: () => void;
  children: React.ReactNode;
}) {
  return (
    <li className={`clip${pinned ? " pinned" : ""}`}>
      <button className="clip-text" title="Copy again" onClick={onCopy}>
        <span className="ellipsis">{text.replace(/\s+/g, " ").trim()}</span>
        <span className="muted small">{copied ? "Copied" : when}</span>
      </button>
      {children}
    </li>
  );
}

export function ClipboardPage({ clips, note }: { clips: Clip[]; note: NoteControl }) {
  const pins = usePins();
  const [copied, setCopied] = useState<string | null>(null);
  const now = Date.now();
  const copy = (text: string) => {
    void bridge().copyClip(text);
    setCopied(text);
    setTimeout(() => setCopied(t => (t === text ? null : t)), 1200);
  };
  const pinnedTexts = new Set(pins.pins.map(p => p.text));
  const recent = clips.filter(c => !pinnedTexts.has(c.text));

  return (
    <div className="clips">
      <div className="clips-head">
        <h1>Clipboard</h1>
        {recent.length > 0 && <button className="mood" onClick={() => void bridge().forgetClip()}>Clear all</button>}
      </div>
      <div className="clip-scroll">
        {pins.pins.length > 0 && (
          <>
            <h2 className="clip-section">Pinned</h2>
            <ul className="clip-list" aria-label="Pinned texts">
              {pins.pins.map(p => (
                <Row key={p.id} text={p.text} when="pinned" pinned copied={copied === p.text} onCopy={() => copy(p.text)}>
                  <button className="icon-button" aria-label="Add to note" title="Add to note" onClick={() => note.append(p.text)}>
                    <Icon name="note" />
                  </button>
                  <button className="icon-button on" aria-label="Unpin" title="Unpin" onClick={() => pins.unpin(p.id)}>
                    <Icon name="pin" />
                  </button>
                </Row>
              ))}
            </ul>
          </>
        )}
        {pins.pins.length > 0 && recent.length > 0 && <h2 className="clip-section">Recent</h2>}
        {recent.length > 0 ? (
          <ul className="clip-list" aria-label="Copied texts">
            {recent.map(c => (
              <Row key={c.text + c.at} text={c.text} when={ago(c.at, now)} copied={copied === c.text} onCopy={() => copy(c.text)}>
                <button className="icon-button" aria-label="Pin" title="Pin: keep it, also after a restart" onClick={() => pins.pin(c.text)}>
                  <Icon name="pin" />
                </button>
                <button className="icon-button" aria-label="Add to note" title="Add to note" onClick={() => note.append(c.text)}>
                  <Icon name="note" />
                </button>
                <button className="icon-button" aria-label="Forget this" title="Forget this" onClick={() => void bridge().forgetClip(c.text)}>
                  <Icon name="close" />
                </button>
              </Row>
            ))}
          </ul>
        ) : (
          <p className="muted small clip-empty">
            Copy some text and it shows up here, your last 10, kept in memory only (passwords from password managers
            are skipped). Pin one to keep it for good.
          </p>
        )}
      </div>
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
  const [confirming, setConfirming] = useState(false); // Clear asks for a second tap
  const [saved, setSaved] = useState<string | null>(null); // "Saved to Note 2026-11-04.txt"
  useEffect(() => {
    if (!confirming) return;
    const t = setTimeout(() => setConfirming(false), 3000);
    return () => clearTimeout(t);
  }, [confirming]);
  useEffect(() => {
    if (!saved) return;
    const t = setTimeout(() => setSaved(null), 4000);
    return () => clearTimeout(t);
  }, [saved]);
  const empty = !note.body.trim();
  const clear = () => {
    if (!confirming) return setConfirming(true);
    setConfirming(false);
    note.edit("");
  };
  const save = async () => {
    const r = await whileDialog(() => bridge().saveNote(note.body)); // the island stays open meanwhile
    if (r.ok && r.path) setSaved(`Saved to ${r.path.split(/[\\/]/).pop()}`);
    else if (!r.cancelled) setSaved("Couldn't save the file");
  };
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
      <div className="note-bar">
        <span className={`muted small${note.status === "error" ? " error-text" : ""}`} role="status">{saved ?? STATUS[note.status]}</span>
        <span className="note-actions">
          <button className="link small" onClick={() => void save()} disabled={empty} title="Save the note as a text file in a folder you choose">
            Save to a folder…
          </button>
          <button className={`link small${confirming ? " danger" : ""}`} onClick={clear} disabled={empty}>
            {confirming ? "Tap again to clear" : "Clear"}
          </button>
        </span>
      </div>
    </div>
  );
}
