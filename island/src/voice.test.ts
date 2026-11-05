import { describe, expect, it, vi } from "vitest";
import { QUICK_ACTIONS, MAX_MESSAGE, quickPrompt } from "./chat";
import { setSoundSettings } from "./sound";
import { isGoodbye, speak, speakable } from "./voice";

describe("speaking", () => {
  it("splits long answers at sentence ends, within BB4's limit", () => {
    const text = Array.from({ length: 40 }, (_, i) => `Sentence number ${i} is here.`).join(" ");
    const pieces = speakable(text, 200);
    expect(pieces.length).toBeGreaterThan(5);
    expect(pieces.every(p => p.length <= 200)).toBe(true);
    expect(pieces.every(p => p.endsWith("."))).toBe(true);
  });

  it("reads words, not code or markdown", () => {
    const [said] = speakable("Use **this** [1]:\n```js\nconst x = 1;\n```\nDone!");
    expect(said).toBe("Use this : (code) Done!");
  });

  it("says nothing while BB is silent", async () => {
    const apiAudio = vi.fn(async () => ({ ok: false }));
    window.bb4Island = { apiAudio } as unknown as typeof window.bb4Island;
    setSoundSettings({ silent: true });
    try {
      await speak("Hello there.").done;
      expect(apiAudio).not.toHaveBeenCalled();
    } finally {
      setSoundSettings({ silent: false });
    }
    await speak("Hello there.").done;
    expect(apiAudio).toHaveBeenCalledOnce();
  });
});

describe("talking", () => {
  it("knows when you want to stop", () => {
    expect(isGoodbye("Stop.")).toBe(true);
    expect(isGoodbye("ok bye")).toBe(false); // only at the start
    expect(isGoodbye("bye BB4")).toBe(true);
    expect(isGoodbye("That's all, thanks")).toBe(true);
    expect(isGoodbye("stopwatch for 5 minutes")).toBe(false);
  });
});

describe("quick actions", () => {
  it("wrap what you copied, cut to fit BB4's limit", () => {
    const summarize = QUICK_ACTIONS.find(a => a.id === "summarize")!;
    expect(quickPrompt(summarize, "owls")).toBe("Summarize this in a few short bullet points:\n\nowls");
    expect(quickPrompt(summarize, "x".repeat(20_000)).length).toBeLessThanOrEqual(MAX_MESSAGE);
  });
});
