import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mockApi } from "../test/mockApi";
import { AssistantSettings } from "./AssistantSettings";

const played = vi.hoisted(() => ({ calls: [] as unknown[][], kind: "neural" }));
vi.mock("../voice/talk", () => ({
  stopTalking: vi.fn(),
  talkKind: () => played.kind,
  talk: (...a: unknown[]) => {
    played.calls.push(a);
    return { started: played.kind !== "none", done: Promise.resolve(null) };
  },
}));

const llm = {
  provider: "ollama", base_url: "http://127.0.0.1:11434", reachable: true, model: "qwen2.5:7b",
  model_installed: true, installed_models: ["qwen2.5:7b"], error: null,
};
const tts = (over = {}) => ({
  available: true,
  voices: [
    { id: "kokoro:af_heart", engine: "kokoro", label: "Heart (US, female)" },
    { id: "kokoro:bm_george", engine: "kokoro", label: "George (UK, male)" },
    { id: "piper:en_US-ryan-high", engine: "piper", label: "en US ryan high (Piper)" },
  ],
  current: "kokoro:af_heart", error: null, ...over,
});

beforeEach(() => {
  played.calls = [];
  played.kind = "neural";
});

describe("voice picker", () => {
  it("lists installed voices and previews the highlighted one", async () => {
    mockApi({ "GET /api/llm/status": () => llm, "GET /api/voice/tts/status": () => tts() });
    const user = userEvent.setup();
    render(<AssistantSettings />);
    const select = await screen.findByRole("combobox", { name: "Voice" });
    expect(select).toHaveValue("kokoro:af_heart");

    await user.selectOptions(select, "kokoro:bm_george");
    await user.click(screen.getByRole("button", { name: "Play sample" }));
    await waitFor(() => expect(played.calls).toHaveLength(1));
    const [text, , voice] = played.calls[0] as [string, unknown, string];
    expect(text).toMatch(/175 euros/);
    expect(voice).toBe("kokoro:bm_george"); // previews the choice WITHOUT saving it
  });

  it("saves the chosen voice only when asked", async () => {
    const { calls } = mockApi({
      "GET /api/llm/status": () => llm,
      "GET /api/voice/tts/status": () => tts(),
      "PUT /api/voice/tts/voice": () => tts({ current: "kokoro:bm_george" }),
    });
    const user = userEvent.setup();
    render(<AssistantSettings />);
    const select = await screen.findByRole("combobox", { name: "Voice" });
    const save = screen.getByRole("button", { name: "Use this voice" });
    expect(save).toBeDisabled(); // already the current voice

    await user.selectOptions(select, "kokoro:bm_george");
    await user.click(screen.getByRole("button", { name: "Play sample" }));
    expect(calls.some((c) => c.method === "PUT")).toBe(false); // preview did not save

    await user.click(save);
    await waitFor(() =>
      expect(calls.find((c) => c.method === "PUT")?.body).toEqual({ voice: "kokoro:bm_george" }),
    );
    expect(await screen.findByText(/BB4 will use this voice from now on/)).toBeInTheDocument();
  });

  it("explains how to get natural voices when none are installed", async () => {
    mockApi({
      "GET /api/llm/status": () => llm,
      "GET /api/voice/tts/status": () => tts({ available: false, voices: [], current: null,
        error: "No neural voice is installed." }),
    });
    render(<AssistantSettings />);
    expect(await screen.findByText(/using your system's offline voice/)).toBeInTheDocument();
    expect(screen.getByText(/voice-setup --tts --yes/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Play sample" })).toBeNull();
  });
});
