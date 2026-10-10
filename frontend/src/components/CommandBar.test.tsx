import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { errorResponse, mockApi, project } from "../test/mockApi";
import { CommandBar } from "./CommandBar";

const hit = {
  project: project({ id: 7, name: "Rocket Engine" }),
  matches: [
    { kind: "project", ref_id: 7, snippet: "⟦Rocket⟧ Engine" },
    { kind: "note", ref_id: 3, snippet: "tested the ⟦nozzle⟧" },
  ],
};

describe("CommandBar", () => {
  it("does not call the API for blank input", async () => {
    const { calls } = mockApi({ "GET /api/search": () => [] });
    render(<CommandBar onSelect={vi.fn()} debounceMs={0} />);
    await userEvent.setup().type(screen.getByRole("combobox"), "   ");
    await new Promise((r) => setTimeout(r, 30));
    expect(calls).toHaveLength(0);
  });

  it("searches, shows highlighted results, and selects with Enter", async () => {
    const { calls } = mockApi({ "GET /api/search": () => [hit] });
    const onSelect = vi.fn();
    const user = userEvent.setup();
    render(<CommandBar onSelect={onSelect} debounceMs={0} />);

    const input = screen.getByRole("combobox", { name: "Search projects" });
    await user.type(input, "rocket");
    expect(await screen.findByRole("option", { name: /Rocket Engine/ })).toBeInTheDocument();
    expect(screen.getByText("nozzle").tagName).toBe("MARK");
    expect(calls.map((c) => c.url)).toContain("/api/search?q=rocket&limit=8");

    await user.keyboard("{Enter}");
    expect(onSelect).toHaveBeenCalledWith(7);
    expect(input).toHaveValue("");
  });

  it("selects a result by clicking it", async () => {
    mockApi({ "GET /api/search": () => [hit] });
    const onSelect = vi.fn();
    const user = userEvent.setup();
    render(<CommandBar onSelect={onSelect} debounceMs={0} />);
    await user.type(screen.getByRole("combobox"), "rocket");
    await user.click(await screen.findByRole("option"));
    expect(onSelect).toHaveBeenCalledWith(7);
  });

  it("navigates with arrow keys", async () => {
    const second = { project: project({ id: 8, name: "Rocket Fuel" }), matches: [] };
    mockApi({ "GET /api/search": () => [hit, second] });
    const onSelect = vi.fn();
    const user = userEvent.setup();
    render(<CommandBar onSelect={onSelect} debounceMs={0} />);
    await user.type(screen.getByRole("combobox"), "rocket");
    await screen.findAllByRole("option");
    await user.keyboard("{ArrowDown}{Enter}");
    expect(onSelect).toHaveBeenCalledWith(8);
  });

  it("shows an empty state and Escape clears", async () => {
    mockApi({ "GET /api/search": () => [] });
    const user = userEvent.setup();
    render(<CommandBar onSelect={vi.fn()} debounceMs={0} />);
    const input = screen.getByRole("combobox");
    await user.type(input, "zzz");
    expect(await screen.findByText("No matches")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(input).toHaveValue("");
  });

  it("shows backend errors instead of failing silently", async () => {
    mockApi({ "GET /api/search": () => errorResponse(500, "database exploded") });
    render(<CommandBar onSelect={vi.fn()} debounceMs={0} />);
    await userEvent.setup().type(screen.getByRole("combobox"), "x");
    await waitFor(() => expect(screen.getByText("database exploded")).toBeInTheDocument());
  });

  it("Ctrl+K focuses the input", async () => {
    mockApi({});
    const user = userEvent.setup();
    render(<CommandBar onSelect={vi.fn()} />);
    await user.keyboard("{Control>}k{/Control}");
    expect(screen.getByRole("combobox")).toHaveFocus();
  });
});


describe("file results", () => {
  const fileHit = {
    file_id: 4,
    folder_id: 1,
    rel_path: "src/engine.py",
    path: "E:\\Docs\\src\\engine.py",
    project_id: null,
    snippet: "def \u27e6ignite\u27e7():",
  };

  it("shows files after projects, highlighted, and Enter copies the path", async () => {
    mockApi({
      "GET /api/search": () => [],
      "GET /api/files/search": () => [fileHit],
    });
    const user = userEvent.setup(); // installs its own clipboard stub; spy on it
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    render(<CommandBar onSelect={vi.fn()} debounceMs={0} />);
    await user.type(screen.getByRole("combobox"), "ignite");
    const option = await screen.findByRole("option", { name: /engine\.py/ });
    expect(within(option).getByText("ignite").tagName).toBe("MARK");
    expect(option).toHaveTextContent("E:\\Docs\\src\\engine.py");

    await user.keyboard("{Enter}");
    expect(writeText).toHaveBeenCalledWith("E:\\Docs\\src\\engine.py");
    expect(await screen.findByText(/Path copied/)).toBeInTheDocument();
  });

  it("falls back to showing the path when the clipboard is unavailable", async () => {
    mockApi({ "GET /api/search": () => [], "GET /api/files/search": () => [fileHit] });
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));
    render(<CommandBar onSelect={vi.fn()} debounceMs={0} />);
    await user.type(screen.getByRole("combobox"), "ignite");
    await user.click(await screen.findByRole("option", { name: /engine\.py/ }));
    expect(await screen.findByText(/^Path: E:/)).toBeInTheDocument();
  });

  it("a failing file search never hides project results", async () => {
    mockApi({
      "GET /api/search": () => [hit],
      "GET /api/files/search": () => errorResponse(500, "index broken"),
    });
    render(<CommandBar onSelect={vi.fn()} debounceMs={0} />);
    await userEvent.setup().type(screen.getByRole("combobox"), "rocket");
    expect(await screen.findByRole("option", { name: /Rocket Engine/ })).toBeInTheDocument();
    expect(screen.queryByText("index broken")).toBeNull();
  });

  it("keyboard navigation moves from projects into files", async () => {
    const onSelect = vi.fn();
    mockApi({ "GET /api/search": () => [hit], "GET /api/files/search": () => [fileHit] });
    const user = userEvent.setup();
    render(<CommandBar onSelect={onSelect} debounceMs={0} />);
    await user.type(screen.getByRole("combobox"), "rocket");
    await screen.findAllByRole("option");
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("option", { name: /engine\.py/ })).toHaveAttribute("aria-selected", "true");
    expect(onSelect).not.toHaveBeenCalled();
  });
});
