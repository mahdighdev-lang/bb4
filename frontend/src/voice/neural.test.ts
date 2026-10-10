import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { errorResponse, mockApi } from "../test/mockApi";
import { speakNeural, splitSentences } from "./neural";
import { stopTalking, talk, talkKind } from "./talk";

describe("splitSentences", () => {
  it("splits on sentence ends and keeps the punctuation", () => {
    expect(splitSentences("You have 175 euros left. Order the compound! Anything else?")).toEqual([
      "You have 175 euros left.",
      "Order the compound!",
      "Anything else?",
    ]);
  });

  it("handles text without final punctuation and extra whitespace", () => {
    expect(splitSentences("  First one.   And a trailing fragment ")).toEqual([
      "First one.",
      "And a trailing fragment",
    ]);
    expect(splitSentences("   ")).toEqual([]);
  });

  it("breaks an over-long sentence, preferring a comma", () => {
    const long = "word ".repeat(30).trim() + ", " + "other ".repeat(30).trim() + ".";
    const parts = splitSentences(long, 200);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((p) => p.length <= 201)).toBe(true);
    expect(parts.join(" ").replace(/\s+/g, " ")).toContain("word");
  });
});

describe("speakNeural pipeline", () => {
  let played: string[];
  let urls: string[];

  beforeEach(() => {
    played = [];
    urls = [];
    vi.stubGlobal("URL", {
      createObjectURL: () => {
        const u = `blob:fake-${urls.length}`;
        urls.push(u);
        return u;
      },
      revokeObjectURL: vi.fn(),
    });
    // An <audio> that "plays" instantly and then ends.
    vi.stubGlobal(
      "Audio",
      class {
        onended: (() => void) | null = null;
        onerror: (() => void) | null = null;
        src: string;
        constructor(src: string) {
          this.src = src;
        }
        play() {
          played.push(this.src);
          queueMicrotask(() => this.onended?.());
          return Promise.resolve();
        }
        pause() {}
      },
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  const wav = () => new Response(new Uint8Array([82, 73, 70, 70]), { headers: { "Content-Type": "audio/wav" } });

  it("speaks each sentence in order, one request per sentence", async () => {
    const texts: string[] = [];
    const { calls } = mockApi({
      "POST /api/voice/speak": (c) => {
        texts.push((c.body as { text: string }).text);
        return wav();
      },
    });
    const r = speakNeural("First sentence. Second sentence! Third?");
    await expect(r.done).resolves.toBeNull();
    expect(texts).toEqual(["First sentence.", "Second sentence!", "Third?"]);
    expect(played).toHaveLength(3);
    expect(calls.every((c) => c.method === "POST")).toBe(true);
  });

  it("asks for the next sentence while the current one is still playing", async () => {
    const order: string[] = [];
    mockApi({
      "POST /api/voice/speak": (c) => {
        order.push(`fetch:${(c.body as { text: string }).text}`);
        return wav();
      },
    });
    // Make playback slow so the prefetch of sentence 2 happens during sentence 1.
    vi.stubGlobal(
      "Audio",
      class {
        onended: (() => void) | null = null;
        onerror: (() => void) | null = null;
        src: string;
        constructor(src: string) {
          this.src = src;
        }
        play() {
          order.push(`play:${this.src}`);
          setTimeout(() => this.onended?.(), 20);
          return Promise.resolve();
        }
        pause() {}
      },
    );
    await speakNeural("One. Two.").done;
    // Sentence 2 is requested before sentence 1 has finished playing (it is
    // requested as sentence 1 starts), so there is no gap waiting for synthesis.
    expect(order).toEqual(["fetch:One.", "fetch:Two.", "play:blob:fake-0", "play:blob:fake-1"]);
  });

  it("uses the chosen voice and strips citation markers and links", async () => {
    const bodies: unknown[] = [];
    mockApi({ "POST /api/voice/speak": (c) => (bodies.push(c.body), wav()) });
    await speakNeural("See [1] https://example.com/x now.", "kokoro:bm_george").done;
    expect(bodies).toEqual([{ text: "See a link now.", voice: "kokoro:bm_george" }]);
  });

  it("reports a server error instead of throwing", async () => {
    mockApi({ "POST /api/voice/speak": () => errorResponse(503, "The voice engine (kokoro) failed.") });
    const problem = await speakNeural("Hello there.").done;
    expect(problem).toBe("The voice engine (kokoro) failed.");
    expect(played).toHaveLength(0);
  });

  it("cancel stops after the current sentence and requests no more", async () => {
    let n = 0;
    mockApi({ "POST /api/voice/speak": () => (n++, wav()) });
    vi.stubGlobal(
      "Audio",
      class {
        onended: (() => void) | null = null;
        onerror: (() => void) | null = null;
        constructor(public src: string) {}
        play() {
          return new Promise<void>(() => undefined); // never finishes on its own
        }
        pause() {}
      },
    );
    const r = speakNeural("One. Two. Three. Four.");
    await new Promise((res) => setTimeout(res, 20));
    r.cancel();
    await expect(r.done).resolves.toBeNull();
    const after = n;
    await new Promise((res) => setTimeout(res, 30));
    expect(n).toBe(after);
    expect(after).toBeLessThan(4);
  });

  it("does nothing for text with nothing to say", async () => {
    const { calls } = mockApi({});
    await expect(speakNeural("[1][2]").done).resolves.toBeNull();
    expect(calls).toHaveLength(0);
  });
});

describe("talk facade (which voice is used)", () => {
  const info = (over = {}) => ({
    available: true, voices: [{ id: "kokoro:af_heart", engine: "kokoro", label: "Heart" }],
    current: "kokoro:af_heart", error: null, ...over,
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    stopTalking();
  });

  it("prefers the neural voice when installed", () => {
    expect(talkKind(info())).toBe("neural");
  });

  it("falls back to an offline system voice, never a cloud one", () => {
    vi.stubGlobal("speechSynthesis", {
      getVoices: () => [
        { name: "Cloud", localService: false, lang: "en-US", default: true },
        { name: "Zira", localService: true, lang: "en-US", default: false },
      ],
      speak: vi.fn(), cancel: vi.fn(),
    });
    vi.stubGlobal("SpeechSynthesisUtterance", class {});
    expect(talkKind(null)).toBe("system");
    expect(talkKind(info({ available: false, voices: [] }))).toBe("system");
  });

  it("is silent when only a cloud voice exists, and says it did not start", () => {
    vi.stubGlobal("speechSynthesis", {
      getVoices: () => [{ name: "Cloud", localService: false, lang: "en-US", default: true }],
      speak: vi.fn(), cancel: vi.fn(),
    });
    vi.stubGlobal("SpeechSynthesisUtterance", class {});
    expect(talkKind(null)).toBe("none");
    const t = talk("Hello", null);
    expect(t.started).toBe(false);
  });
});
