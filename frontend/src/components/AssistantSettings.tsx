import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import type { CodeModelStatus, LLMStatus, TtsStatus } from "../types";
import { stopTalking, talk } from "../voice/talk";

const SAMPLE =
  "Hi, this is how I sound. You still have 175 euros left in the telescope budget, " +
  "and the polishing compound is the next thing to order.";

const message = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

export function AssistantSettings() {
  const [status, setStatus] = useState<LLMStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [model, setModel] = useState("");
  const [busy, setBusy] = useState(false);
  const [tts, setTts] = useState<TtsStatus | null>(null);
  const [voiceId, setVoiceId] = useState("");
  const [voiceMsg, setVoiceMsg] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [code, setCode] = useState<CodeModelStatus | null>(null);
  const [codeModel, setCodeModel] = useState("");
  const [codeMsg, setCodeMsg] = useState<string | null>(null);

  useEffect(() => {
    api
      .codeModel()
      .then((s) => {
        setCode(s);
        setCodeModel(s.model ?? "qwen2.5-coder:7b");
      })
      .catch(() => setCode(null));
  }, []);

  const saveCode = async (value: string) => {
    setCodeMsg(null);
    try {
      const s = await api.chooseCodeModel(value);
      setCode(s);
      if (s.model) setCodeModel(s.model);
    } catch (e) {
      setCodeMsg(message(e));
    }
  };

  useEffect(() => {
    api
      .ttsStatus()
      .then((s) => {
        setTts(s);
        setVoiceId(s.current ?? "");
      })
      .catch(() => setTts(null));
    return () => stopTalking();
  }, []);

  const preview = async () => {
    setVoiceMsg(null);
    setPlaying(true);
    const { started, done } = talk(SAMPLE, tts, voiceId || undefined);
    if (!started) {
      setVoiceMsg("No voice is available to play a sample.");
      setPlaying(false);
      return;
    }
    const problem = await done;
    if (problem) setVoiceMsg(problem);
    setPlaying(false);
  };

  const useVoice = async () => {
    try {
      const s = await api.chooseVoice(voiceId);
      setTts(s);
      setVoiceMsg("Saved. BB4 will use this voice from now on.");
    } catch (e) {
      setVoiceMsg(message(e));
    }
  };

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

      <section aria-label="Model">
        <h2>Model</h2>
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
      </section>
      {code && (
        <section aria-label="Coding model" className="voice-settings">
          <h2>Coding model</h2>
          <p className="muted">
            Programming questions (writing, fixing or explaining code, error messages, setup and
            deployment steps) can go to a separate model trained for code. Switching between the
            two models takes a few seconds, because only one fits on the graphics card.
          </p>
          <p role="status" className={code.enabled && !code.installed ? "error" : undefined}>
            {!code.enabled
              ? "Off: programming questions are answered by the main model."
              : code.installed
                ? `Using ${code.model} for programming questions.`
                : `${code.model} isn't installed. Run: ollama pull ${code.model}`}
          </p>
          <div className="row">
            <label>
              Coding model{" "}
              <input
                aria-label="Coding model name"
                list="installed-models"
                value={codeModel}
                maxLength={100}
                onChange={(e) => setCodeModel(e.target.value)}
              />
            </label>
            <button onClick={() => void saveCode(codeModel.trim())} disabled={!codeModel.trim()}>
              Use for coding
            </button>
            <button onClick={() => void saveCode("off")} disabled={!code.enabled}>
              Turn off
            </button>
          </div>
          {codeMsg && (
            <p role="alert" className="error">
              {codeMsg}
            </p>
          )}
        </section>
      )}
      <section aria-label="Voice" className="voice-settings">
        <h2>Voice</h2>
        {tts?.available ? (
          <>
            <p className="muted">
              Pick the voice BB4 speaks with. Everything is generated on this computer.
            </p>
            <div className="row">
              <label>
                Voice{" "}
                <select
                  aria-label="Voice"
                  value={voiceId}
                  onChange={(e) => setVoiceId(e.target.value)}
                >
                  {tts.voices.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </label>
              <button onClick={() => void preview()} disabled={playing}>
                {playing ? "Playing…" : "Play sample"}
              </button>
              <button onClick={() => void useVoice()} disabled={!voiceId || voiceId === tts.current}>
                Use this voice
              </button>
            </div>
          </>
        ) : (
          <p className="muted">
            BB4 is using your system&apos;s offline voice. For a more natural voice, run{" "}
            <code>pip install -e ".[tts]"</code> and{" "}
            <code>python -m bb4 voice-setup --tts --yes</code>, then reload this page.
          </p>
        )}
        {voiceMsg && (
          <p className="muted" role="status">
            {voiceMsg}
          </p>
        )}
      </section>

      <p className="muted">
        Tip: BB4 was tested with qwen2.5:7b, which answers in a few seconds on a 4 GB graphics
        card. Smaller models such as llama3.2:3b are faster but made more mistakes in testing.
      </p>
    </main>
  );
}
