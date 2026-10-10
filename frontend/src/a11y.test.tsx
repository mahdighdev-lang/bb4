import axe from "axe-core";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import App from "./App";
import { mockApi, project } from "./test/mockApi";

// jsdom has no layout/colour engine, so contrast is checked by hand, not here.
async function violations(el: Element) {
  const result = await axe.run(el, { rules: { "color-contrast": { enabled: false } } });
  return result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`);
}

describe("accessibility (axe-core)", () => {
  it("the checker itself detects a known violation (guards against a vacuous pass)", async () => {
    const { container } = render(<button />);
    const found = await violations(container);
    expect(found.some((v) => v.startsWith("button-name"))).toBe(true);
  });

  it("project view, command bar results and delete dialog have no violations", async () => {
    window.location.hash = "#/projects/1";
    mockApi({
      "GET /api/projects": () => [project()],
      "GET /api/projects/1": () => project(),
      "GET /api/projects/1/notes": () => [
        { id: 1, project_id: 1, body: "a note", created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" },
      ],
      "GET /api/projects/1/actions": () => [
        { id: 2, project_id: 1, title: "an action", done: false, completed_at: null, created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" },
      ],
      "GET /api/search": () => [
        { project: project(), matches: [{ kind: "note", ref_id: 1, snippet: "a \u27e6note\u27e7" }] },
      ],
    });
    const user = userEvent.setup();
    const { container } = render(<App />);
    await screen.findByDisplayValue("Alpha");
    expect(await violations(container)).toEqual([]);

    await user.type(screen.getByRole("combobox", { name: "Search projects" }), "note");
    // Scope to the results list: <select> options also have role "option".
    await within(await screen.findByRole("listbox")).findByRole("option");
    expect(await violations(container)).toEqual([]);

    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: /Delete project/ }));
    await screen.findByRole("alertdialog");
    expect(await violations(container)).toEqual([]);
  });
});


describe("accessibility: folders view", () => {
  it("folders list and grant dialog have no violations", async () => {
    window.location.hash = "#/folders";
    mockApi({
      "GET /api/projects": () => [project()],
      "GET /api/folders": () => [
        { id: 1, path: "E:\\Docs", project_id: null, created_at: "2026-01-01T00:00:00Z", last_scanned_at: null, file_count: 3 },
      ],
    });
    const user = userEvent.setup();
    const { container } = render(<App />);
    await screen.findByText("E:\\Docs");
    expect(await violations(container)).toEqual([]);

    await user.type(screen.getByLabelText("Folder path"), "E:\\More");
    await user.click(screen.getByRole("button", { name: "Grant access…" }));
    await screen.findByRole("alertdialog");
    expect(await violations(container)).toEqual([]);
  });
});


describe("accessibility: assistant", () => {
  it("assistant view and project assistant results have no violations", async () => {
    window.location.hash = "#/projects/1";
    const sources = [{ n: 1, kind: "project", ref_id: 1, label: "Alpha" }];
    mockApi({
      "GET /api/projects": () => [project()],
      "GET /api/projects/1": () => project(),
      "GET /api/projects/1/notes": () => [],
      "GET /api/projects/1/actions": () => [],
      "POST /api/projects/1/ai/summary": () => ({
        summary: "Alpha is under way [1].", cited: [1], sources, omitted: 0, model: "m", elapsed_ms: 1,
      }),
      "POST /api/projects/1/ai/suggestions": () => ({
        suggestions: [{ title: "Do the thing", why: "because", sources: [1] }],
        sources, omitted: 0, model: "m", elapsed_ms: 1,
      }),
      "GET /api/llm/status": () => ({
        provider: "ollama", base_url: "http://127.0.0.1:11434", reachable: true, model: "m",
        model_installed: true, installed_models: ["m"], error: null,
      }),
    });
    const user = userEvent.setup();
    const { container } = render(<App />);
    await screen.findByDisplayValue("Alpha");
    await user.click(screen.getByRole("button", { name: "Summarise project" }));
    await screen.findByText(/under way/);
    await user.click(screen.getByRole("button", { name: "Suggest next actions" }));
    await screen.findByText("Do the thing");
    expect(await violations(container)).toEqual([]);

    await user.click(screen.getByRole("button", { name: "Assistant" }));
    await screen.findByRole("status");
    expect(await violations(container)).toEqual([]);
  });
});


describe("accessibility: voice controls", () => {
  it("chat view with voice available has no violations", async () => {
    window.location.hash = "";
    mockApi({
      "GET /api/projects": () => [project()],
      "GET /api/chats": () => [],
      "GET /api/voice/status": () => ({
        available: true, model: "distil-small.en", engine_installed: true,
        model_downloaded: true, error: null,
      }),
    });
    const { container } = render(<App />);
    await screen.findByRole("button", { name: "Voice conversation" });
    expect(await violations(container)).toEqual([]);
  });
});