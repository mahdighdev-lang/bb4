import { render, screen, waitFor } from "@testing-library/react";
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
    expect(calls.at(-1)?.url).toBe("/api/search?q=rocket&limit=8");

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
