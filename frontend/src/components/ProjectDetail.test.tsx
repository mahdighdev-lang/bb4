import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { errorResponse, mockApi, project } from "../test/mockApi";
import { ProjectDetail } from "./ProjectDetail";

const note = { id: 11, project_id: 1, body: "first note", created_at: "2026-01-02T00:00:00.000Z", updated_at: "2026-01-02T00:00:00.000Z" };
const action = { id: 21, project_id: 1, title: "write spec", done: false, completed_at: null, created_at: "2026-01-02T00:00:00.000Z", updated_at: "2026-01-02T00:00:00.000Z" };

function setup(extra: Record<string, (c: never) => unknown> = {}) {
  const api = mockApi({
    "GET /api/projects/1": () => project(),
    "GET /api/projects/1/notes": () => [note],
    "GET /api/projects/1/actions": () => [action],
    "GET /api/chats": () => [],
    "GET /api/projects/1/memory": () => ({ project_id: 1, content: "", updated_at: null }),
    ...extra,
  });
  const onChanged = vi.fn();
  const onDeleted = vi.fn();
  render(<ProjectDetail projectId={1} onChanged={onChanged} onDeleted={onDeleted} />);
  return { ...api, onChanged, onDeleted, user: userEvent.setup() };
}

describe("ProjectDetail", () => {
  it("shows the project with its notes and next actions", async () => {
    setup();
    expect(await screen.findByDisplayValue("Alpha")).toBeInTheDocument();
    expect(screen.getByText("first note")).toBeInTheDocument();
    expect(screen.getByText("write spec")).toBeInTheDocument();
  });

  it("deleting requires explicit confirmation", async () => {
    const { calls, user, onDeleted } = setup({ "DELETE /api/projects/1": () => undefined });
    await screen.findByDisplayValue("Alpha");

    await user.click(screen.getByRole("button", { name: /Delete project/ }));
    const dialog = screen.getByRole("alertdialog");
    expect(dialog).toHaveTextContent("1 note(s) and 1 next action(s)");
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);

    // Cancel: nothing is deleted.
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);

    // Confirm: now it is.
    await user.click(screen.getByRole("button", { name: /Delete project/ }));
    await user.click(screen.getByRole("button", { name: "Delete project" }));
    await waitFor(() => expect(onDeleted).toHaveBeenCalled());
    expect(calls.filter((c) => c.method === "DELETE").map((c) => c.url)).toEqual([
      "/api/projects/1?confirm=true",
    ]);
  });

  it("Cancel is focused first so Enter cannot delete", async () => {
    const { user } = setup();
    await screen.findByDisplayValue("Alpha");
    await user.click(screen.getByRole("button", { name: /Delete project/ }));
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
  });

  it("a failed delete keeps the project and shows the error", async () => {
    const { user, onDeleted } = setup({
      "DELETE /api/projects/1": () => errorResponse(500, "disk full"),
    });
    await screen.findByDisplayValue("Alpha");
    await user.click(screen.getByRole("button", { name: /Delete project/ }));
    await user.click(screen.getByRole("button", { name: "Delete project" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("disk full");
    expect(onDeleted).not.toHaveBeenCalled();
  });

  it("adds a next action and refreshes", async () => {
    let actions = [action];
    const { calls, user, onChanged } = setup({
      "GET /api/projects/1/actions": () => actions,
      "POST /api/projects/1/actions": (c: { body: { title: string } }) => {
        const created = { ...action, id: 22, title: c.body.title };
        actions = [...actions, created];
        return created;
      },
    } as never);
    await screen.findByDisplayValue("Alpha");
    await user.type(screen.getByLabelText("New next action"), "ship it");
    await user.click(screen.getByRole("button", { name: "Add action" }));
    expect(await screen.findByText("ship it")).toBeInTheDocument();
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ title: "ship it" });
    expect(onChanged).toHaveBeenCalled();
    expect(screen.getByLabelText("New next action")).toHaveValue("");
  });

  it("toggling an action sends done=true", async () => {
    const { calls, user } = setup({
      "PATCH /api/actions/21": () => ({ ...action, done: true }),
    });
    await screen.findByDisplayValue("Alpha");
    await user.click(screen.getByRole("checkbox"));
    await waitFor(() =>
      expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ done: true }),
    );
  });

  it("saves edited project fields", async () => {
    const { calls, user } = setup({
      "PATCH /api/projects/1": () => project({ name: "Beta", status: "paused" }),
    });
    const name = await screen.findByLabelText("Project name");
    const save = screen.getByRole("button", { name: "Save changes" });
    expect(save).toBeDisabled(); // nothing changed yet
    await user.clear(name);
    await user.type(name, "Beta");
    await user.selectOptions(screen.getByRole("combobox"), "paused");
    await user.click(save);
    await waitFor(() =>
      expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({
        name: "Beta",
        description: "first project",
        status: "paused",
      }),
    );
  });

  it("shows an error when the project cannot be loaded", async () => {
    mockApi({
      "GET /api/projects/1": () => errorResponse(404, "Project 1 not found"),
      "GET /api/projects/1/notes": () => errorResponse(404, "Project 1 not found"),
      "GET /api/projects/1/actions": () => errorResponse(404, "Project 1 not found"),
    });
    render(<ProjectDetail projectId={1} onChanged={vi.fn()} onDeleted={vi.fn()} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Project 1 not found");
  });
});


describe("undo", () => {
  it("restores a deleted note via undo", async () => {
    const { calls, user } = setup({
      "DELETE /api/notes/11": () => undefined,
      "POST /api/projects/1/notes": () => ({ ...note, id: 12 }),
    });
    await screen.findByText("first note");
    await user.click(screen.getByRole("button", { name: "Delete" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Deleted note");
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === "POST")?.body).toEqual({ body: "first note" }),
    );
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("restoring a completed action keeps it completed", async () => {
    const doneAction = { ...action, done: true, completed_at: "2026-01-03T00:00:00.000Z" };
    const { calls, user } = setup({
      "GET /api/projects/1/actions": () => [doneAction],
      "DELETE /api/actions/21": () => undefined,
      "POST /api/projects/1/actions": () => ({ ...action, id: 22 }),
      "PATCH /api/actions/22": () => ({ ...doneAction, id: 22 }),
    });
    await screen.findByText("write spec");
    await user.click(screen.getByRole("button", { name: /Delete action write spec/ }));
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ done: true }),
    );
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ title: "write spec" });
  });
});

describe("dirty reporting", () => {
  it("reports unsaved edits and clears on save", async () => {
    const reports: boolean[] = [];
    mockApi({
      "GET /api/projects/1": () => project(),
      "GET /api/projects/1/notes": () => [],
      "GET /api/projects/1/actions": () => [],
      "PATCH /api/projects/1": () => project({ description: "changed" }),
    });
    const user = userEvent.setup();
    render(
      <ProjectDetail projectId={1} onChanged={vi.fn()} onDeleted={vi.fn()}
        onDirtyChange={(d) => reports.push(d)} />,
    );
    const desc = await screen.findByLabelText("Project description");
    await user.clear(desc);
    await user.type(desc, "changed");
    await waitFor(() => expect(reports.at(-1)).toBe(true));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(reports.at(-1)).toBe(false));
  });

  it("counts typed-but-unsent notes as unsaved", async () => {
    const reports: boolean[] = [];
    mockApi({
      "GET /api/projects/1": () => project(),
      "GET /api/projects/1/notes": () => [],
      "GET /api/projects/1/actions": () => [],
    });
    render(
      <ProjectDetail projectId={1} onChanged={vi.fn()} onDeleted={vi.fn()}
        onDirtyChange={(d) => reports.push(d)} />,
    );
    await userEvent.setup().type(await screen.findByLabelText("New note"), "draft");
    await waitFor(() => expect(reports.at(-1)).toBe(true));
  });
});
