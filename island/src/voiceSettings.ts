// BB4's voice for the island: which one (BB4's own setting, shared with the BB4 app) and whether
// every chat answer is read aloud (remembered on this PC).
import { useCallback, useEffect, useState } from "react";
import { bridge } from "./bridge";

export interface VoiceOption {
  id: string;
  label: string;
}

export interface VoiceSettings {
  voices: VoiceOption[];
  current: string | null;
  available: boolean;        // BB4 has a neural voice installed
  listening: boolean;        // BB4 can turn speech into text
  readAloud: boolean;
  choose(id: string): void;
  setReadAloud(on: boolean): void;
}

const KEY = "bb4-island-read-aloud";
const saved = () => {
  try {
    return localStorage.getItem(KEY) === "on";
  } catch {
    return false;
  }
};

export function useVoiceSettings(): VoiceSettings {
  const [voices, setVoices] = useState<VoiceOption[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const [available, setAvailable] = useState(false);
  const [listening, setListening] = useState(false);
  const [readAloud, setRead] = useState(saved);

  useEffect(() => {
    void bridge().api<{ available: boolean; voices: VoiceOption[]; current: string | null }>("GET", "/api/voice/tts/status")
      .then(r => {
        if (!r.ok || !r.data) return;
        setVoices(r.data.voices);
        setCurrent(r.data.current);
        setAvailable(r.data.available);
      });
    void bridge().api<{ available: boolean }>("GET", "/api/voice/status").then(r => setListening(Boolean(r.ok && r.data?.available)));
  }, []);

  const choose = useCallback((id: string) => {
    setCurrent(id);
    void bridge().api("PUT", "/api/voice/tts/voice", { voice: id });
  }, []);

  const setReadAloud = useCallback((on: boolean) => {
    setRead(on);
    try {
      localStorage.setItem(KEY, on ? "on" : "off");
    } catch {
      /* this time only */
    }
  }, []);

  return { voices, current, available, listening, readAloud, choose, setReadAloud };
}
