import { afterEach, describe, expect, it, vi } from "vitest";
import { SilenceDetector } from "./recorder";
import { hasOfflineVoice, localVoices, pickVoice, speak, speakable } from "./speech";

describe("SilenceDetector", () => {
  const feedAll = (d: SilenceDetector, steps: [number, number][]) =>
    steps.map(([level, t]) => d.feed(level, t));

  it("ends the recording after speech followed by enough quiet", () => {
    const d = new SilenceDetector({ silenceMs: 1000, minSpeechMs: 300, noSpeechMs: 8000 });
    const out = feedAll(d, [
      [0.0, 0], [0.1, 100], [0.1, 500], [0.0, 900], [0.0, 1400], [0.0, 1600],
    ]);
    expect(out).toEqual(["idle", "speech", "speech", "idle", "idle", "done"]);
  });

  it("does not end while the speaker keeps going, even with short pauses", () => {
    const d = new SilenceDetector({ silenceMs: 1000, minSpeechMs: 300 });
    const out = feedAll(d, [[0.1, 0], [0.0, 400], [0.1, 800], [0.0, 1500], [0.1, 1900]]);
    expect(out).not.toContain("done");
  });

  it("ignores a short blip (cough or click) and keeps waiting", () => {
    const d = new SilenceDetector({ silenceMs: 500, minSpeechMs: 300, noSpeechMs: 5000 });
    const out = feedAll(d, [[0.1, 0], [0.0, 100], [0.0, 700], [0.0, 1000]]);
    expect(out).not.toContain("done");
    // real speech afterwards still works
    expect(d.feed(0.1, 1200)).toBe("speech");
    expect(d.feed(0.1, 1700)).toBe("speech");
    expect(d.feed(0.0, 2300)).toBe("done");
  });

  it("gives up when nobody speaks", () => {
    const d = new SilenceDetector({ noSpeechMs: 3000 });
    expect(d.feed(0, 0)).toBe("idle");
    expect(d.feed(0, 2900)).toBe("idle");
    expect(d.feed(0, 3000)).toBe("gave-up");
  });

  it("uses the threshold to separate speech from room noise", () => {
    const d = new SilenceDetector({ threshold: 0.05 });
    expect(d.feed(0.04, 0)).toBe("idle");
    expect(d.feed(0.06, 10)).toBe("speech");
  });
});

describe("speech output (offline voices only)", () => {
  const voice = (name: string, local: boolean, lang = "en-US", def = false) =>
    ({ name, localService: local, lang, default: def, voiceURI: name }) as SpeechSynthesisVoice;

  function installSynth(voices: SpeechSynthesisVoice[]) {
    const spoken: SpeechSynthesisUtterance[] = [];
    const synth = {
      getVoices: () => voices,
      speak: vi.fn((u: SpeechSynthesisUtterance) => {
        spoken.push(u);
        queueMicrotask(() => u.onend?.(new Event("end") as SpeechSynthesisEvent));
      }),
      cancel: vi.fn(),
    };
    vi.stubGlobal("speechSynthesis", synth);
    vi.stubGlobal(
      "SpeechSynthesisUtterance",
      class {
        text: string;
        voice: SpeechSynthesisVoice | null = null;
        lang = "";
        rate = 1;
        onend: ((e: SpeechSynthesisEvent) => void) | null = null;
        onerror: ((e: SpeechSynthesisErrorEvent) => void) | null = null;
        constructor(text: string) {
          this.text = text;
        }
      },
    );
    return { synth, spoken };
  }

  afterEach(() => vi.unstubAllGlobals());

  it("never uses a cloud (non-local) voice, even when it is the only one", () => {
    const { synth } = installSynth([voice("Microsoft Aria Online (Natural)", false)]);
    expect(localVoices()).toEqual([]);
    expect(pickVoice()).toBeUndefined();
    expect(hasOfflineVoice()).toBe(false);
    const r = speak("Hello there");
    expect(r.started).toBe(false);
    expect(synth.speak).not.toHaveBeenCalled(); // stays silent instead of leaking text
  });

  it("prefers a local English voice over online ones", () => {
    const { spoken } = installSynth([
      voice("Online Natural", false, "en-US", true),
      voice("Microsoft Zira Desktop", true, "en-US"),
    ]);
    expect(pickVoice()?.name).toBe("Microsoft Zira Desktop");
    expect(speak("Hello").started).toBe(true);
    expect(spoken[0].voice?.name).toBe("Microsoft Zira Desktop");
  });

  it("resolves when speech ends, and cancels any previous speech first", async () => {
    const { synth } = installSynth([voice("Zira", true)]);
    const r = speak("One moment please");
    await expect(r.done).resolves.toBeUndefined();
    expect(synth.cancel).toHaveBeenCalled();
  });

  it("makes text pleasant to hear", () => {
    expect(speakable("You need to order it [1][2]. See https://example.com/a?b=1 now."))
      .toBe("You need to order it . See a link now.");
    expect(speakable("**Bold** and `code` # heading")).toBe("Bold and code heading");
  });

  it("is silent for empty text", () => {
    installSynth([voice("Zira", true)]);
    expect(speak("   [1]  ").started).toBe(false);
  });
});
