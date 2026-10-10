import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { errorResponse, mockApi } from "../test/mockApi";
import { AssistantPanel } from "./AssistantPanel";

const sources = [
  { n: 1, kind: "project", ref_id: 5, label: "Aurora" },
  { n: 2, kind: "note", ref_id: 9, label: "Mirror grinding started" },
  { n: 3, kind: "action", ref_id: 4, label: "Order compound" },
];

const summary = {
  summary: "The telescope build is under way [1][2].",
  cited: [1, 2],
  sources,
  omitted: 1,
  model: "llama3.2:3b",
  elapsed_ms: 4200,
};

const suggestions = {
  suggestions: [
    { title: "Test the mirror", why: "Grinding is nearly done", sources: [2] },
    { title: "Mount the focuser", why: "It arrives next week", sources: [] },
  ],
  sources,
  omitted: 0,
  model: "llama3.2:3b",
  elapsed_ms: 5100,
};

describe("AssistantPanel", () => {
  it("summarises, labels the model, and shows which records were cited", async () => {
    const { calls } = mockApi({ "POST /api/projects/5/ai/summary": () => summary });
    const user = userEvent.setup();
    render(<AssistantPanel projectId={5} onAddAction={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "Summarise project" }));

    expect(await screen.findByText(/telescope build is under way/)).toBeInTheDocument();
    expect(calls[0]).toMatchObject({ method: "POST", url: "/api/projects/5/ai/summary" });
    expect(screen.getByText(/small local model\. It can be wrong/)).toBeInTheDocument();
    expect(screen.getByText(/Based on 3 record\(s\) \(1 more did not fit\)/)).toBeInTheDocument();
    expect(screen.getByText("Mirror grinding started").closest("li")).toHaveClass("cited");
    expect(screen.getByText("Order compound").closest("li")).not.toHaveClass("cited");
  });

  it("proposals are only added when the user clicks, one at a time", async () => {
    mockApi({ "POST /api/projects/5/ai/suggestions": () => suggestions });
    const onAddAction = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<AssistantPanel projectId={5} onAddAction={onAddAction} />);
    await user.click(screen.getByRole("button", { name: "Suggest next actions" }));

    expect(await screen.findByText("Test the mirror")).toBeInTheDocument();
    expect(screen.getByText(/Nothing is added until you click/)).toBeInTheDocument();
    expect(onAddAction).not.toHaveBeenCalled();

    const [first] = screen.getAllByRole("button", { name: "Add as next action" });
    await user.click(first);
    expect(onAddAction).toHaveBeenCalledTimes(1);
    expect(onAddAction).toHaveBeenCalledWith("Test the mirror");
    expect(await screen.findByRole("button", { name: "Added" })).toBeDisabled();
    expect(screen.getAllByRole("button", { name: "Add as next action" })).toHaveLength(1);
  });

  it("dismissing hides a proposal without adding it", async () => {
    mockApi({ "POST /api/projects/5/ai/suggestions": () => suggestions });
    const onAddAction = vi.fn();
    const user = userEvent.setup();
    render(<AssistantPanel projectId={5} onAddAction={onAddAction} />);
    await user.click(screen.getByRole("button", { name: "Suggest next actions" }));
    await user.click(await screen.findByRole("button", { name: "Dismiss Test the mirror" }));
    expect(screen.queryByText("Test the mirror")).toBeNull();
    expect(screen.getByText("Mount the focuser")).toBeInTheDocument();
    expect(onAddAction).not.toHaveBeenCalled();
  });

  it("a failure to add is shown and the proposal stays available", async () => {
    mockApi({ "POST /api/projects/5/ai/suggestions": () => suggestions });
    const onAddAction = vi.fn().mockRejectedValue(new Error("Project 5 not found"));
    const user = userEvent.setup();
    render(<AssistantPanel projectId={5} onAddAction={onAddAction} />);
    await user.click(screen.getByRole("button", { name: "Suggest next actions" }));
    await user.click((await screen.findAllByRole("button", { name: "Add as next action" }))[0]);
    expect(await screen.findByRole("alert")).toHaveTextContent("Project 5 not found");
    expect(screen.getAllByRole("button", { name: "Add as next action" })).toHaveLength(2);
  });

  it("shows an honest empty state", async () => {
    mockApi({
      "POST /api/projects/5/ai/suggestions": () => ({ ...suggestions, suggestions: [] }),
    });
    render(<AssistantPanel projectId={5} onAddAction={vi.fn()} />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Suggest next actions" }));
    expect(await screen.findByText("No new suggestions.")).toBeInTheDocument();
  });

  it.each([
    [503, "Ollama is not running at http://127.0.0.1:11434. Start it and try again."],
    [504, "The model did not answer within 180s."],
    [502, "The model's answer was not usable. Try again."],
  ])("shows the server's explanation for HTTP %i", async (status, detail) => {
    mockApi({ "POST /api/projects/5/ai/summary": () => errorResponse(status, detail) });
    render(<AssistantPanel projectId={5} onAddAction={vi.fn()} />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Summarise project" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(detail);
    expect(screen.queryByText(/Written by/)).toBeNull();
  });

  it("disables both buttons while running and Cancel aborts without an error", async () => {
    let aborted = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: string, init?: RequestInit) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => {
              aborted = true;
              reject(new DOMException("Aborted", "AbortError"));
            });
          }),
      ),
    );
    const user = userEvent.setup();
    render(<AssistantPanel projectId={5} onAddAction={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "Summarise project" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Thinking");
    expect(screen.getByRole("button", { name: "Summarise project" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Suggest next actions" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
    expect(aborted).toBe(true);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "Summarise project" })).toBeEnabled();
  });

  it("abandons the request when the project view is closed", async () => {
    let aborted = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: string, init?: RequestInit) =>
          new Promise((_r, reject) => {
            init?.signal?.addEventListener("abort", () => {
              aborted = true;
              reject(new DOMException("Aborted", "AbortError"));
            });
          }),
      ),
    );
    const user = userEvent.setup();
    const { unmount } = render(<AssistantPanel projectId={5} onAddAction={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "Summarise project" }));
    unmount();
    expect(aborted).toBe(true);
  });
});
