import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api";
import type { Chat, MemoryProposal } from "../types";

const message = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");
const MAX = 2000;

/** The project's chats and its shared memory. Memory is plain text you own:
 *  every chat in the project can see it, nothing outside the project can. */
export function ProjectMemoryPanel({ projectId }: { projectId: number }) {
  const [chats, setChats] = useState<Chat[]>([]);
  const [saved, setSaved] = useState("");
  const [draft, setDraft] = useState("");
  const [proposal, setProposal] = useState<MemoryProposal | null>(null);
  const [drafting, setDrafting] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    try {
      const [all, mem] = await Promise.all([api.listChats(), api.getMemory(projectId)]);
      setChats(all.filter((c) => c.project_id === projectId));
      setSaved(mem.content);
      setDraft(mem.content);
      setError(null);
    } catch (e) {
      setError(message(e));
    }
  }, [projectId]);

  useEffect(() => {
    void load();
    return () => controller.current?.abort();
  }, [load]);

  const dirty = draft !== saved;

  const save = async (content: string, done: string) => {
    try {
      const mem = await api.saveMemory(projectId, content);
      setSaved(mem.content);
      setDraft(mem.content);
      setNote(done);
      setError(null);
    } catch (e) {
      setError(message(e));
    }
  };

  const suggest = async () => {
    controller.current?.abort();
    const ctl = new AbortController();
    controller.current = ctl;
    setDrafting(true);
    setProposal(null);
    setNote(null);
    try {
      setProposal(await api.suggestMemory(projectId, ctl.signal));
      setError(null);
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) setError(message(e));
    } finally {
      setDrafting(false);
    }
  };

  return (
    <>
      <section aria-label="Project chats">
        <h2>Chats</h2>
        <p className="muted">
          Chats in this project see this project&apos;s notes, actions and linked folders, its
          memory below, and each other&apos;s earlier messages. Nothing from other projects.
        </p>
        <div className="row">
          <a className="button-link" href={`#/chat/new/${projectId}`}>
            New chat in this project
          </a>
        </div>
        {chats.length === 0 ? (
          <p className="empty">No chats in this project yet.</p>
        ) : (
          <ul className="items">
            {chats.map((c) => (
              <li key={c.id}>
                <a href={`#/chat/${c.id}`}>{c.title}</a>
                <span className="muted">{new Date(c.updated_at).toLocaleDateString()}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label="Project memory">
        <h2>Project memory</h2>
        <p className="muted">
          A short note every chat in this project reads before answering. You write it, or
          approve a draft; BB4 never changes it on its own.
        </p>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <textarea
          aria-label="Memory text"
          rows={5}
          maxLength={MAX}
          placeholder="- Budget limit is 250 EUR&#10;- We decided on a plywood tube"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <div className="row">
          <button
            disabled={!dirty}
            onClick={() => void save(draft, draft.trim() ? "Memory saved." : "Memory cleared.")}
          >
            Save memory
          </button>
          <button
            className="link"
            disabled={!saved && !draft}
            onClick={() => void save("", "Memory cleared.")}
          >
            Clear
          </button>
          <span className="spacer" />
          <span className="muted">
            {draft.length}/{MAX}
          </span>
          <button onClick={() => void suggest()} disabled={drafting}>
            {drafting ? "Drafting…" : "Suggest an update"}
          </button>
        </div>
        {note && (
          <p className="muted" role="status">
            {note}
          </p>
        )}

        {proposal && (
          <article className="ai-result" aria-label="Proposed memory">
            <h3>Proposed update</h3>
            <p className="note-body">{proposal.proposal}</p>
            {proposal.generated ? (
              <p className="muted">
                Drafted by {proposal.model} from {proposal.based_on_chats} chat(s). Nothing is saved
                until you accept it.
              </p>
            ) : (
              <p className="muted">BB4 has nothing to draft from yet.</p>
            )}
            <div className="row">
              {proposal.generated && (
                <button
                  onClick={() => {
                    setDraft(proposal.proposal);
                    setProposal(null);
                    setNote("Draft copied into the box. Edit it, then press Save memory.");
                  }}
                >
                  Use this draft
                </button>
              )}
              <button className="link" onClick={() => setProposal(null)}>
                Discard
              </button>
            </div>
          </article>
        )}
      </section>
    </>
  );
}
