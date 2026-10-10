import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import App from "./App";
import { errorResponse, mockApi, project } from "./test/mockApi";

describe("App", () => {
  it("lists projects and opens one from the sidebar", async () => {
    mockApi({
      "GET /api/projects": () => [project({ id: 1, name: "Alpha" }), project({ id: 2, name: "Beta" })],
      "GET /api/projects/2": () => project({ id: 2, name: "Beta" }),
      "GET /api/projects/2/notes": () => [],
      "GET /api/projects/2/actions": () => [],
    });
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: /Beta/ }));
    expect(await screen.findByDisplayValue("Beta")).toBeInTheDocument();
    expect(window.location.hash).toBe("#/projects/2");
  });

  it("restores the selected project from the URL hash", async () => {
    window.location.hash = "#/projects/1";
    mockApi({
      "GET /api/projects": () => [project()],
      "GET /api/projects/1": () => project(),
      "GET /api/projects/1/notes": () => [],
      "GET /api/projects/1/actions": () => [],
    });
    render(<App />);
    expect(await screen.findByDisplayValue("Alpha")).toBeInTheDocument();
  });

  it("creates a project and selects it", async () => {
    let list = [] as ReturnType<typeof project>[];
    mockApi({
      "GET /api/projects": () => list,
      "POST /api/projects": () => {
        list = [project({ id: 5, name: "Fresh" })];
        return list[0];
      },
      "GET /api/projects/5": () => list[0],
      "GET /api/projects/5/notes": () => [],
      "GET /api/projects/5/actions": () => [],
    });
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText("No projects yet. Add your first one above.");
    await user.type(screen.getByLabelText("New project name"), "Fresh");
    await user.click(screen.getByRole("button", { name: "Add" }));
    expect(await screen.findByDisplayValue("Fresh")).toBeInTheDocument();
  });

  it("shows a banner when the backend is down", async () => {
    mockApi({ "GET /api/projects": () => errorResponse(500, "boom") });
    render(<App />);
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("boom"));
  });
});


describe("unsaved changes guard", () => {
  const twoProjects = () =>
    mockApi({
      "GET /api/projects": () => [project({ id: 1, name: "Alpha" }), project({ id: 2, name: "Beta" })],
      "GET /api/projects/1": () => project({ id: 1, name: "Alpha" }),
      "GET /api/projects/1/notes": () => [],
      "GET /api/projects/1/actions": () => [],
      "GET /api/projects/2": () => project({ id: 2, name: "Beta" }),
      "GET /api/projects/2/notes": () => [],
      "GET /api/projects/2/actions": () => [],
    });

  it("switches freely when nothing is unsaved", async () => {
    window.location.hash = "#/projects/1";
    twoProjects();
    const user = userEvent.setup();
    render(<App />);
    await screen.findByDisplayValue("Alpha");
    await user.click(screen.getByRole("button", { name: /Beta/ }));
    expect(await screen.findByDisplayValue("Beta")).toBeInTheDocument();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("asks before discarding unsaved edits; Cancel keeps them", async () => {
    window.location.hash = "#/projects/1";
    twoProjects();
    const user = userEvent.setup();
    render(<App />);
    const desc = await screen.findByLabelText("Project description");
    await user.type(desc, " more");
    await user.click(screen.getByRole("button", { name: /Beta/ }));

    expect(await screen.findByRole("alertdialog")).toHaveTextContent("Discard unsaved changes?");
    expect(window.location.hash).toBe("#/projects/1");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByLabelText("Project description")).toHaveValue("first project more");
  });

  it("Discard proceeds to the other project", async () => {
    window.location.hash = "#/projects/1";
    twoProjects();
    const user = userEvent.setup();
    render(<App />);
    await user.type(await screen.findByLabelText("Project description"), " more");
    await user.click(screen.getByRole("button", { name: /Beta/ }));
    await user.click(await screen.findByRole("button", { name: "Discard changes" }));
    expect(await screen.findByDisplayValue("Beta")).toBeInTheDocument();
    expect(window.location.hash).toBe("#/projects/2");
  });

  it("warns on tab close only while there are unsaved edits", async () => {
    window.location.hash = "#/projects/1";
    twoProjects();
    render(<App />);
    const desc = await screen.findByLabelText("Project description");
    const closeTab = () => {
      const e = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    };
    expect(closeTab()).toBe(false);
    await userEvent.setup().type(desc, "x");
    await waitFor(() => expect(closeTab()).toBe(true));
  });
});


describe("navigation to Folders", () => {
  it("opens the Folders view from the header and restores it from the hash", async () => {
    mockApi({
      "GET /api/projects": () => [],
      "GET /api/folders": () => [],
    });
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole("button", { name: "Folders" }));
    expect(await screen.findByText("Folders BB4 may read")).toBeInTheDocument();
    expect(window.location.hash).toBe("#/folders");
  });

  it("asks before leaving unsaved edits for the Folders view", async () => {
    window.location.hash = "#/projects/1";
    mockApi({
      "GET /api/projects": () => [project()],
      "GET /api/projects/1": () => project(),
      "GET /api/projects/1/notes": () => [],
      "GET /api/projects/1/actions": () => [],
      "GET /api/folders": () => [],
    });
    const user = userEvent.setup();
    render(<App />);
    await user.type(await screen.findByLabelText("Project description"), " more");
    await user.click(screen.getByRole("button", { name: "Folders" }));
    expect(await screen.findByRole("alertdialog")).toHaveTextContent("Discard unsaved changes?");
    expect(window.location.hash).toBe("#/projects/1");
  });
});
