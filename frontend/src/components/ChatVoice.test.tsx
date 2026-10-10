import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { errorResponse, mockApi, project } from "../test/mockApi";
import { ChatView } from "./ChatView";

// --- controllable microphone and speech --------------------------------------
const mic = vi.hoisted(() => ({
  opts: null as null | { onAutoStop?: (why: string) => void },
  rec: null as null | { stop: ReturnType<typeof vi.fn>; cancel: ReturnType<typeof vi.fn> },
  start: null as null | ReturnType<typeof vi.fn>,
}));
const tts = vi.hoisted(() => ({
  speak: vi.fn(),
  stop: vi.fn(),
  offline: true,
}));

vi.mock("../voice/recorder", () => ({
  micSupported: () => true,
  startRecording: (...args: unknown[]) => (mic.start as unknown as (...a: unknown[]) => unknown)(...args),
}));
vi.mock("../voice/speech", () => ({
  ttsSupported: () => true,
  hasOfflineVoice: () => tts.offline,
  speak: (...a: unknown[]) => tts.speak(...a),
  stopSpeaking: () => tts.stop(),
}));

const AUDIO = () => new Blob([new Uint8Array(4000)], { type: "audio/webm" });
const reply = (content: string, id = 20) => ({
  id, conversation_id: 1, role: "assistant" as const, content, created_at: "t",
  meta: { sources: [], cited: [], grounded: true,
          web: { requested: false, used: false, query: null, errors: [] },
          model: "qwen2.5:7b", elapsed_ms: 1000 },
});
const chat = { id: 1, title: "t", created_at: "t", updated_at: "t" };
const available = { available: true, model: "distil-small.en", engine_installed: true, model_downloaded: true, error: null };

beforeEach(() => {
  tts.offline = true;
  tts.speak = vi.fn(() => ({ started: true, done: Promise.resolve() }));
  tts.stop = vi.fn();
  mic.opts = null;
  mic.rec = { stop: vi.fn(async () => AUDIO()), cancel: vi.fn() };
  mic.start = vi.fn(async (opts) => {
    mic.opts = opts;
    return mic.rec;
  });
});

function setup(routes: Record<string, (c: never) => unknown> = {}) {
  const api = mockApi({
    "GET /api/chats": () => [],
    "GET /api/voice/status": () => available,
    "POST /api/chats": () => chat,
    ...routes,
  } as never);
  const { unmount } = render(
    <ChatView chatId={null} projects={[project({ id: 7, name: "Aurora" })]} onOpenChat={vi.fn()} />,
  );
  return { ...api, user: userEvent.setup(), unmount };
}

const listening = async (n: number) => {
  await waitFor(() => expect(mic.start).toHaveBeenCalledTimes(n));
  await waitFor(() => expect(mic.opts).not.toBeNull());
};
const endOfSpeech = () => act(() => mic.opts!.onAutoStop?.("silence"));

describe("voice availability", () => {
  it("explains why voice is off when the speech engine isn't set up", async () => {
    setup({
      "GET /api/voice/status": () => ({
        ...available, available: false, model_downloaded: false,
        error: "The speech model 'distil-small.en' isn't downloaded yet. Run: python -m bb4 voice-setup --yes",
      }),
    });
    expect(await screen.findByText(/Voice input isn't set up yet/)).toBeInTheDocument();
    expect(screen.getByText(/voice-setup --yes/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Speak" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Voice conversation" })).toBeDisabled();
    expect(mic.start).not.toHaveBeenCalled(); // never touches the microphone
  });

  it("tells the user the audio stays on this computer", async () => {
    setup();
    expect(await screen.findByText(/turned into text on this computer; the audio is never saved/)).toBeInTheDocument();
  });
});

describe("dictation (Speak)", () => {
  it("puts the transcript in the box for review and does NOT send it", async () => {
    const { calls, user } = setup({
      "POST /api/voice/transcribe": () => ({ text: "what is still open on the telescope", duration_s: 3, elapsed_ms: 900, model: "m" }),
    });
    await waitFor(() => expect(screen.getByRole("button", { name: "Speak" })).toBeEnabled());
    await user.click(screen.getByRole("button", { name: "Speak" }));
    expect(await screen.findByRole("button", { name: "Stop recording" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Stop recording" }));

    await waitFor(() =>
      expect(screen.getByLabelText("Message")).toHaveValue("what is still open on the telescope"),
    );
    const tx = calls.find((c) => c.url === "/api/voice/transcribe");
    expect(tx?.method).toBe("POST");
    expect(tx?.body).toBeInstanceOf(Blob);
    expect(calls.some((c) => c.url.includes("/messages"))).toBe(false); // nothing was sent
  });

  it("appends to what is already typed", async () => {
    const { user } = setup({
      "POST /api/voice/transcribe": () => ({ text: "and the budget", duration_s: 1, elapsed_ms: 1, model: "m" }),
    });
    await waitFor(() => expect(screen.getByRole("button", { name: "Speak" })).toBeEnabled());
    await user.type(screen.getByLabelText("Message"), "Tell me about the telescope");
    await user.click(screen.getByRole("button", { name: "Speak" }));
    await user.click(await screen.findByRole("button", { name: "Stop recording" }));
    await waitFor(() =>
      expect(screen.getByLabelText("Message")).toHaveValue("Tell me about the telescope and the budget"),
    );
  });

  it("says so when nothing was heard", async () => {
    const { calls, user } = setup();
    mic.rec!.stop = vi.fn(async () => new Blob([new Uint8Array(10)], { type: "audio/webm" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Speak" })).toBeEnabled());
    await user.click(screen.getByRole("button", { name: "Speak" }));
    await user.click(await screen.findByRole("button", { name: "Stop recording" }));
    expect(await screen.findByText(/I didn't catch anything/)).toBeInTheDocument();
    expect(calls.some((c) => c.url === "/api/voice/transcribe")).toBe(false); // too small to bother
  });

  it("explains a blocked microphone", async () => {
    const { user } = setup();
    mic.start = vi.fn(async () => {
      throw new DOMException("denied", "NotAllowedError");
    });
    await waitFor(() => expect(screen.getByRole("button", { name: "Speak" })).toBeEnabled());
    await user.click(screen.getByRole("button", { name: "Speak" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Microphone access was blocked");
  });

  it("shows the engine's error when transcription fails", async () => {
    const { user } = setup({
      "POST /api/voice/transcribe": () => errorResponse(503, "The speech engine couldn't start."),
    });
    await waitFor(() => expect(screen.getByRole("button", { name: "Speak" })).toBeEnabled());
    await user.click(screen.getByRole("button", { name: "Speak" }));
    await user.click(await screen.findByRole("button", { name: "Stop recording" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The speech engine couldn't start.");
    expect(screen.getByLabelText("Message")).toHaveValue("");
  });
});

describe("reading answers aloud", () => {
  const withReply = () =>
    setup({
      "GET /api/chats": () => [chat],
    });

  it("reads a reply with an offline voice", async () => {
    mockApi({
      "GET /api/chats": () => [chat],
      "GET /api/voice/status": () => available,
      "GET /api/chats/1": () => ({ chat, messages: [reply("You still need to order the compound.", 11)] }),
    });
    render(<ChatView chatId={1} projects={[]} onOpenChat={vi.fn()} />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Read aloud" }));
    expect(tts.speak).toHaveBeenCalledWith("You still need to order the compound.");
    void withReply;
  });

  it("stays quiet and explains when there is no offline voice", async () => {
    tts.speak = vi.fn(() => ({ started: false, done: Promise.resolve() }));
    mockApi({
      "GET /api/chats": () => [chat],
      "GET /api/voice/status": () => available,
      "GET /api/chats/1": () => ({ chat, messages: [reply("Hello", 11)] }),
    });
    render(<ChatView chatId={1} projects={[]} onOpenChat={vi.fn()} />);
    await userEvent.setup().click(await screen.findByRole("button", { name: "Read aloud" }));
    expect(await screen.findByText(/No offline voice was found/)).toBeInTheDocument();
  });
});

describe("hands-free voice conversation", () => {
  const transcripts = (...texts: string[]) => {
    const queue = [...texts];
    return () => ({ text: queue.shift() ?? "", duration_s: 2, elapsed_ms: 500, model: "m" });
  };

  it("listens, answers, speaks, listens again, and ends on 'stop'", async () => {
    const { calls, user } = setup({
      "POST /api/voice/transcribe": transcripts("what is still open on the telescope", "stop"),
      "POST /api/chats/1/messages": () => reply("You need to order polishing compound."),
    });
    await waitFor(() => expect(screen.getByRole("button", { name: "Voice conversation" })).toBeEnabled());
    await user.click(screen.getByRole("button", { name: "Voice conversation" }));

    await listening(1);
    expect(screen.getByRole("group", { name: "Voice conversation" })).toHaveTextContent("Listening");
    await endOfSpeech();

    // The question was sent as a normal chat message, web OFF, then spoken back.
    await waitFor(() => expect(tts.speak).toHaveBeenCalledWith("You need to order polishing compound."));
    const sent = calls.find((c) => c.url === "/api/chats/1/messages");
    expect(sent?.body).toEqual({ content: "what is still open on the telescope", web: false });
    expect(screen.getByText("You need to order polishing compound.")).toBeInTheDocument();

    // It goes back to listening on its own; "stop" ends it.
    await listening(2);
    await endOfSpeech(); // the second recording is "stop"
    await waitFor(() => expect(screen.queryByRole("group", { name: "Voice conversation" })).toBeNull());
    expect(screen.getByText("Voice conversation ended.")).toBeInTheDocument();
    expect(calls.filter((c) => c.url === "/api/chats/1/messages")).toHaveLength(1); // "stop" wasn't sent as a question
  });

  it("never uses the web in hands-free mode, even if the switch is on", async () => {
    const { calls, user } = setup({
      "POST /api/voice/transcribe": transcripts("what is a dobsonian telescope", "stop"),
      "POST /api/chats/1/messages": () => reply("A kind of reflector."),
    });
    await waitFor(() => expect(screen.getByRole("button", { name: "Voice conversation" })).toBeEnabled());
    await user.click(screen.getByLabelText(/Search the web for this message/));
    await user.click(screen.getByRole("button", { name: "Voice conversation" }));
    await listening(1);
    await endOfSpeech();
    await waitFor(() => expect(calls.some((c) => c.url === "/api/chats/1/messages")).toBe(true));
    expect(calls.find((c) => c.url === "/api/chats/1/messages")?.body).toMatchObject({ web: false });
    expect(screen.getByText(/Web search is off during voice conversations/)).toBeInTheDocument();
  });

  it("stops after several silent rounds instead of listening forever", async () => {
    const { user } = setup({ "POST /api/voice/transcribe": transcripts("", "", "") });
    await waitFor(() => expect(screen.getByRole("button", { name: "Voice conversation" })).toBeEnabled());
    await user.click(screen.getByRole("button", { name: "Voice conversation" }));
    for (let round = 1; round <= 3; round++) {
      await listening(round);
      await endOfSpeech();
    }
    expect(await screen.findByText(/I didn't hear anything for a while/)).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Voice conversation" })).toBeNull();
  });

  it("End conversation stops the microphone and the speech immediately", async () => {
    const { user } = setup();
    await waitFor(() => expect(screen.getByRole("button", { name: "Voice conversation" })).toBeEnabled());
    await user.click(screen.getByRole("button", { name: "Voice conversation" }));
    await listening(1);
    await user.click(screen.getByRole("button", { name: "End conversation" }));
    expect(mic.rec!.cancel).toHaveBeenCalled();
    expect(tts.stop).toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole("group", { name: "Voice conversation" })).toBeNull());
  });

  it("won't start without an offline voice, and never opens the microphone", async () => {
    tts.offline = false;
    const { user } = setup();
    await waitFor(() => expect(screen.getByRole("button", { name: "Voice conversation" })).toBeEnabled());
    await user.click(screen.getByRole("button", { name: "Voice conversation" }));
    expect(await screen.findByText(/No offline voice was found on this computer/)).toBeInTheDocument();
    expect(mic.start).not.toHaveBeenCalled();
  });

  it("a failed answer ends the conversation and shows why", async () => {
    const { user } = setup({
      "POST /api/voice/transcribe": transcripts("hello there"),
      "POST /api/chats/1/messages": () => errorResponse(503, "Ollama doesn't seem to be running."),
    });
    await waitFor(() => expect(screen.getByRole("button", { name: "Voice conversation" })).toBeEnabled());
    await user.click(screen.getByRole("button", { name: "Voice conversation" }));
    await listening(1);
    await endOfSpeech();
    expect(await screen.findByRole("alert")).toHaveTextContent("Ollama doesn't seem to be running.");
    await waitFor(() => expect(screen.queryByRole("group", { name: "Voice conversation" })).toBeNull());
    expect(tts.speak).not.toHaveBeenCalled();
  });

  it("leaving the screen releases the microphone and stops speech", async () => {
    const { user, unmount } = setup();
    await waitFor(() => expect(screen.getByRole("button", { name: "Voice conversation" })).toBeEnabled());
    await user.click(screen.getByRole("button", { name: "Voice conversation" }));
    await listening(1);
    unmount();
    expect(mic.rec!.cancel).toHaveBeenCalled();
    expect(tts.stop).toHaveBeenCalled();
  });
});