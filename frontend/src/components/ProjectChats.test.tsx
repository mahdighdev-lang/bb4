import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { errorResponse, mockApi, project, type Call } from "../test/mockApi";
import { ChatView } from "./ChatView";
import { ProjectMemoryPanel } from "./ProjectMemoryPanel";

const chat = (over = {}) => ({
  id: 1, title: "Tube discussion", project_id: 7, created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-02T00:00:00Z", ...over,
});
const mem = (content = "", updated_at: string | null = null) => ({ project_id: 7, content, updated_at });
const reply = (over = {}) => ({
  id: 20, conversation_id: 1, role: "assistant" as const, content: "We chose plywood.",
  created_at: "t",
  meta: { sources: [], cited: [], grounded: true,
          web: { requested: false, used: false, query: null, errors: [] },
          model: "qwen2.5:7b", elapsed_ms: 1 },
  ...over,
});
const projects = [project({ id: 7, name: "Aurora" }), project({ id: 8, name: "Kitchen" })];

describe("project chats and memory panel", () => {
  it("lists only this project's chats and links to new ones", async () => {
    mockApi({
      "GET /api/chats": () => [chat(), chat({ id: 2, title: "Budget", project_id: 7 }),
                               chat({ id: 3, title: "Other project", project_id: 8 }),
                               chat({ id: 4, title: "General chat", project_id: null })],
      "GET /api/projects/7/memory": () => mem(),
    });
    render(<ProjectMemoryPanel projectId={7} />);
    expect(await screen.findByRole("link", { name: "Tube discussion" })).toHaveAttribute("href", "#/chat/1");
    expect(screen.getByRole("link", { name: "Budget" })).toBeInTheDocument();
    expect(screen.queryByText("Other project")).toBeNull();
    expect(screen.queryByText("General chat")).toBeNull();
    expect(screen.getByRole("link", { name: "New chat in this project" })).toHaveAttribute("href", "#/chat/new/7");
  });

  it("edits, saves and clears memory", async () => {
    let saved = "- Budget limit is 250 EUR";
    const { calls } = mockApi({
      "GET /api/chats": () => [],
      "GET /api/projects/7/memory": () => mem(saved),
      "PUT /api/projects/7/memory": (c) => {
        saved = (c.body as { content: string }).content;
        return mem(saved, "t");
      },
    });
    const user = userEvent.setup();
    render(<ProjectMemoryPanel projectId={7} />);
    const box = await screen.findByLabelText("Memory text");
    await waitFor(() => expect(box).toHaveValue("- Budget limit is 250 EUR"));
    expect(screen.getByRole("button", { name: "Save memory" })).toBeDisabled(); // unchanged

    await user.type(box, "\n- Prefers plywood");
    await user.click(screen.getByRole("button", { name: "Save memory" }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === "PUT")?.body).toEqual({
        content: "- Budget limit is 250 EUR\n- Prefers plywood",
      }),
    );
    expect(await screen.findByText("Memory saved.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Clear" }));
    await waitFor(() => expect(screen.getByLabelText("Memory text")).toHaveValue(""));
    expect(await screen.findByText("Memory cleared.")).toBeInTheDocument();
  });

  it("a suggested update is only a draft until accepted AND saved", async () => {
    const { calls } = mockApi({
      "GET /api/chats": () => [],
      "GET /api/projects/7/memory": () => mem("- old fact"),
      "POST /api/projects/7/memory/suggest": () => ({
        proposal: "- old fact\n- plywood tube chosen", generated: true, based_on_chats: 2,
        model: "qwen2.5:7b", elapsed_ms: 3000,
      }),
    });
    const user = userEvent.setup();
    render(<ProjectMemoryPanel projectId={7} />);
    await screen.findByLabelText("Memory text");
    await user.click(screen.getByRole("button", { name: "Suggest an update" }));

    const draft = await screen.findByRole("article", { name: "Proposed memory" });
    expect(draft).toHaveTextContent("plywood tube chosen");
    expect(draft).toHaveTextContent("Nothing is saved until you accept it");
    expect(calls.some((c) => c.method === "PUT")).toBe(false); // nothing saved yet

    await user.click(screen.getByRole("button", { name: "Use this draft" }));
    expect(screen.getByLabelText("Memory text")).toHaveValue("- old fact\n- plywood tube chosen");
    expect(calls.some((c) => c.method === "PUT")).toBe(false); // still not saved
    expect(screen.getByRole("button", { name: "Save memory" })).toBeEnabled();
  });

  it("discarding a draft leaves memory untouched", async () => {
    mockApi({
      "GET /api/chats": () => [],
      "GET /api/projects/7/memory": () => mem("- keep"),
      "POST /api/projects/7/memory/suggest": () => ({
        proposal: "- something else", generated: true, based_on_chats: 1, model: "m", elapsed_ms: 1,
      }),
    });
    const user = userEvent.setup();
    render(<ProjectMemoryPanel projectId={7} />);
    await screen.findByLabelText("Memory text");
    await user.click(screen.getByRole("button", { name: "Suggest an update" }));
    await user.click(await screen.findByRole("button", { name: "Discard" }));
    expect(screen.queryByRole("article", { name: "Proposed memory" })).toBeNull();
    expect(screen.getByLabelText("Memory text")).toHaveValue("- keep");
  });

  it("says plainly when there is nothing to draft from", async () => {
    mockApi({
      "GET /api/chats": () => [],
      "GET /api/projects/7/memory": () => mem(),
      "POST /api/projects/7/memory/suggest": () => ({
        proposal: "There's nothing to base a memory on yet.", generated: false,
        based_on_chats: 0, model: "", elapsed_ms: 0,
      }),
    });
    const user = userEvent.setup();
    render(<ProjectMemoryPanel projectId={7} />);
    await screen.findByLabelText("Memory text");
    await user.click(screen.getByRole("button", { name: "Suggest an update" }));
    expect(await screen.findByText("BB4 has nothing to draft from yet.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Use this draft" })).toBeNull();
  });

  it("shows save errors", async () => {
    mockApi({
      "GET /api/chats": () => [],
      "GET /api/projects/7/memory": () => mem(),
      "PUT /api/projects/7/memory": () => errorResponse(422, "Memory must be at most 2000 characters"),
    });
    const user = userEvent.setup();
    render(<ProjectMemoryPanel projectId={7} />);
    await user.type(await screen.findByLabelText("Memory text"), "x");
    await user.click(screen.getByRole("button", { name: "Save memory" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("at most 2000 characters");
  });
});

describe("chat screen inside a project", () => {
  function setup(chatId: number | null, newProject: number | null, routes: Record<string, (c: Call) => unknown> = {}) {
    const api = mockApi({
      "GET /api/chats": () => [chat(), chat({ id: 5, title: "Kitchen talk", project_id: 8 }),
                               chat({ id: 6, title: "Loose", project_id: null })],
      "GET /api/projects/7/memory": () => mem("- Budget limit is 250 EUR"),
      "GET /api/projects/8/memory": () => ({ project_id: 8, content: "", updated_at: null }),
      ...routes,
    });
    const onOpenChat = vi.fn();
    render(<ChatView chatId={chatId} newChatProjectId={newProject} projects={projects} onOpenChat={onOpenChat} />);
    return { ...api, onOpenChat, user: userEvent.setup() };
  }

  it("shows the project, its memory, and project badges in the list", async () => {
    setup(1, null, { "GET /api/chats/1": () => ({ chat: chat(), messages: [] }) });
    expect(await screen.findByRole("link", { name: "Aurora" })).toHaveAttribute("href", "#/projects/7");
    await waitFor(() => expect(screen.getByText(/Project memory/)).toBeInTheDocument());
    const list = screen.getByLabelText("Conversations");
    expect(within(list).getByText("Loose")).toBeInTheDocument();
    expect(within(list).getAllByText("Kitchen").length).toBeGreaterThan(0); // badge + option
  });

  it("filters the chat list by project or General", async () => {
    const { user } = setup(null, null);
    await screen.findByText("Tube discussion");
    const list = screen.getByLabelText("Conversations");
    await user.selectOptions(within(list).getByRole("combobox"), "General");
    expect(within(list).queryByText("Tube discussion")).toBeNull();
    expect(within(list).getByText("Loose")).toBeInTheDocument();
    await user.selectOptions(within(list).getByRole("combobox"), "Aurora");
    expect(within(list).getByText("Tube discussion")).toBeInTheDocument();
    expect(within(list).queryByText("Kitchen talk")).toBeNull();
    expect(within(list).getByRole("button", { name: "New chat in this project" })).toBeInTheDocument();
  });

  it("a new chat started from a project is created inside it", async () => {
    const { calls, user } = setup(null, 7, {
      "POST /api/chats": () => chat({ id: 9 }),
      "POST /api/chats/9/messages": () => reply({ conversation_id: 9 }),
    });
    expect(await screen.findByText(/Project:/)).toHaveTextContent("Aurora");
    await user.type(screen.getByLabelText("Message"), "what did we decide?");
    await user.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByText("We chose plywood.");
    expect(calls.find((c) => c.method === "POST" && c.url === "/api/chats")?.body).toEqual({ project_id: 7 });
  });

  it("a General chat is created without a project", async () => {
    const { calls, user } = setup(null, null, {
      "POST /api/chats": () => chat({ id: 9, project_id: null }),
      "POST /api/chats/9/messages": () => reply({ conversation_id: 9 }),
    });
    await screen.findByText(/General chat/);
    await user.type(screen.getByLabelText("Message"), "hello there");
    await user.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByText("We chose plywood.");
    expect(calls.find((c) => c.method === "POST" && c.url === "/api/chats")?.body).toEqual({ project_id: null });
  });

  it("moves a chat between projects and back to General", async () => {
    const { calls, user } = setup(1, null, {
      "GET /api/chats/1": () => ({ chat: chat(), messages: [] }),
      "PATCH /api/chats/1": (c) => chat({ project_id: (c.body as { project_id: number | null }).project_id }),
    });
    const move = await screen.findByRole("combobox", { name: "Move this chat to" });
    await waitFor(() => expect(move).toHaveValue("7"));
    await user.selectOptions(move, "Kitchen");
    await waitFor(() => expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ project_id: 8 }));
    await user.selectOptions(move, "General");
    await waitFor(() =>
      expect(calls.filter((c) => c.method === "PATCH").at(-1)?.body).toEqual({ project_id: null }),
    );
  });

  it("'Remember this' adds one line to the project's memory", async () => {
    const { calls, user } = setup(1, null, {
      "GET /api/chats/1": () => ({ chat: chat(), messages: [reply()] }),
      "POST /api/projects/7/memory/append": () => mem("- Budget limit is 250 EUR\n- We chose plywood."),
    });
    await user.click(await screen.findByRole("button", { name: "Remember this" }));
    expect(await screen.findByText("Added to project memory.")).toBeInTheDocument();
    expect(calls.find((c) => c.url.endsWith("/memory/append"))?.body).toEqual({ text: "We chose plywood." });
  });

  it("General chats have no memory or 'Remember this'", async () => {
    setup(6, null, {
      "GET /api/chats/6": () => ({ chat: chat({ id: 6, project_id: null }), messages: [reply({ id: 30 })] }),
    });
    await screen.findByText("We chose plywood.");
    expect(screen.queryByRole("button", { name: "Remember this" })).toBeNull();
    expect(screen.queryByText(/Project memory/)).toBeNull();
  });

  it("labels memory and earlier-chat sources", async () => {
    const meta = { ...reply().meta, sources: [
      { n: 1, kind: "memory", label: "Project memory", ref_id: 7, project_id: 7, path: null, url: null, origin: null },
      { n: 2, kind: "chat", label: "Tube discussion", ref_id: 11, project_id: 7, path: null, url: null, origin: null },
    ], cited: [1] };
    const { user } = setup(1, null, {
      "GET /api/chats/1": () => ({ chat: chat(), messages: [reply({ meta })] }),
    });
    await user.click(await screen.findByText(/Based on 2 source\(s\)/));
    expect(screen.getByText("project memory")).toBeInTheDocument();
    expect(screen.getByText("earlier chat")).toBeInTheDocument();
  });
});
