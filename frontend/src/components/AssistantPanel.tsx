import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import type { AiSuggestions, AiSummary, ContextSource } from "../types";

interface Props {
  projectId: number;
  /** Adds the proposal as a real next action (an explicit user decision). */
  onAddAction: (title: string) => Promise<void>;
}

type Job = "summary" | "suggestions";

const message = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

function Sources({ sources, cited, omitted }: { sources: ContextSource[]; cited: number[]; omitted: number }) {
  return (
    <details className="ai-sources">
      <summary>
        Based on {sources.length} record(s)
        {omitted > 0 ? ` (${omitted} more didn't fit)` : ""}
      </summary>
      <ol>
        {sources.map((s) => (
          <li key={s.n} value={s.n} className={cited.includes(s.n) ? "cited" : undefined}>
            <em>{s.kind}</em> {s.label}
            {cited.includes(s.n) && <span className="muted"> · cited</span>}
          </li>
        ))}
      </ol>
    </details>
  );
}

export function AssistantPanel({ projectId, onAddAction }: Props) {
  const [running, setRunning] = useState<Job | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<AiSummary | null>(null);
  const [proposals, setProposals] = useState<AiSuggestions | null>(null);
  const [added, setAdded] = useState<Set<string>>(new Set());
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const controller = useRef<AbortController | null>(null);

  // Live elapsed-time counter: local models can take a while.
  useEffect(() => {
    if (!running) return;
    setSeconds(0);
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [running]);

  // Abandon an in-flight request when leaving the project.
  useEffect(() => () => controller.current?.abort(), []);

  const run = async (job: Job) => {
    controller.current?.abort();
    const ctl = new AbortController();
    controller.current = ctl;
    setRunning(job);
    setError(null);
    try {
      if (job === "summary") {
        setSummary(await api.summarize(projectId, ctl.signal));
      } else {
        setProposals(await api.suggestActions(projectId, ctl.signal));
        setAdded(new Set());
        setDismissed(new Set());
      }
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return;
      setError(message(e));
    } finally {
      if (controller.current === ctl) setRunning(null);
    }
  };

  const visible = proposals?.suggestions.filter((s) => !dismissed.has(s.title)) ?? [];

  return (
    <section aria-label="Assistant" className="assistant">
      <h2>Assistant</h2>
      <p className="muted">
        This runs on a model right here on your computer, so nothing leaves it. It only looks at
        this project&apos;s records, and it won&apos;t change anything unless you say so.
      </p>
      <div className="row">
        <button disabled={running !== null} onClick={() => void run("summary")}>
          Summarise project
        </button>
        <button disabled={running !== null} onClick={() => void run("suggestions")}>
          Suggest next actions
        </button>
        {running && (
          <>
            <span role="status" className="muted">
              Thinking it over… {seconds}s
            </span>
            <button className="link" onClick={() => controller.current?.abort()}>
              Cancel
            </button>
          </>
        )}
      </div>

      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}

      {summary && (
        <article className="ai-result" aria-label="Summary">
          <p className="note-body">{summary.summary}</p>
          {summary.generated !== false && (
            <>
              <p className="muted">
                Written by {summary.model}, a small model running on your computer. It can get
                things wrong, so it&apos;s worth checking against the sources.
              </p>
              <Sources sources={summary.sources} cited={summary.cited} omitted={summary.omitted} />
            </>
          )}
        </article>
      )}

      {proposals && (
        <article className="ai-result" aria-label="Suggested next actions">
          {proposals.generated === false ? (
            <p className="empty">
              There&apos;s nothing in this project to base suggestions on yet. Add a note or a
              next action and try again.
            </p>
          ) : visible.length === 0 ? (
            <p className="empty">Nothing new to suggest right now.</p>
          ) : (
            <ul className="items">
              {visible.map((s) => (
                <li key={s.title}>
                  <div>
                    <strong>{s.title}</strong>
                    <div className="muted">{s.why}</div>
                  </div>
                  <div className="row">
                    <button
                      disabled={added.has(s.title)}
                      onClick={async () => {
                        try {
                          await onAddAction(s.title);
                          setAdded((a) => new Set(a).add(s.title));
                        } catch (e) {
                          setError(message(e));
                        }
                      }}
                    >
                      {added.has(s.title) ? "Added" : "Add as next action"}
                    </button>
                    <button
                      className="link"
                      aria-label={`Dismiss ${s.title}`}
                      onClick={() => setDismissed((d) => new Set(d).add(s.title))}
                    >
                      ✕
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {proposals.generated !== false && (
            <>
              <p className="muted">
                Suggested by {proposals.model}. Nothing gets added unless you click.
              </p>
              <Sources
                sources={proposals.sources}
                cited={[...new Set(proposals.suggestions.flatMap((s) => s.sources))]}
                omitted={proposals.omitted}
              />
            </>
          )}
        </article>
      )}
    </section>
  );
}
