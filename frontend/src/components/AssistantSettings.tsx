import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import type { LLMStatus } from "../types";

const message = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

export function AssistantSettings() {
  const [status, setStatus] = useState<LLMStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [model, setModel] = useState("");
  const [busy, setBusy] = useState(false);

  const check = useCallback(async () => {
    setBusy(true);
    try {
      const s = await api.llmStatus();
      setStatus(s);
      setModel((m) => m || s.model);
      setError(null);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void check();
  }, [check]);

  const save = async () => {
    setBusy(true);
    try {
      const s = await api.chooseModel(model.trim());
      setStatus(s);
      setError(null);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };

  const ready = status?.reachable && status.model_installed;

  return (
    <main className="detail">
      <h2 className="page-title">Assistant</h2>
      <p className="muted">
        BB4&apos;s assistant uses a language model that runs right here on your computer through
        Ollama. Nothing goes over the internet, and it&apos;s free to use.
      </p>

      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}

      {status && (
        <section aria-label="Model status">
          <p role="status" className={ready ? undefined : "error"}>
            {ready
              ? `Ready to go: ${status.model} is installed and Ollama is running.`
              : (status.error ?? "Something isn't quite ready yet.")}
          </p>
          <p className="muted">
            Server: {status.base_url} ({status.reachable ? "reachable" : "not reachable"})
          </p>
          {status.installed_models.length > 0 && (
            <p className="muted">Installed models: {status.installed_models.join(", ")}</p>
          )}
        </section>
      )}

      <div className="row">
        <label>
          Model{" "}
          <input
            aria-label="Model name"
            list="installed-models"
            value={model}
            maxLength={100}
            onChange={(e) => setModel(e.target.value)}
          />
        </label>
        <datalist id="installed-models">
          {status?.installed_models.map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>
        <button onClick={() => void save()} disabled={busy || !model.trim()}>
          Use this model
        </button>
        <button onClick={() => void check()} disabled={busy}>
          Check again
        </button>
      </div>
      <p className="muted">
        Tip: BB4 was tested with qwen2.5:7b, which answers in a few seconds on a 4 GB graphics
        card. Smaller models such as llama3.2:3b are faster but made more mistakes in testing.
      </p>
    </main>
  );
}
