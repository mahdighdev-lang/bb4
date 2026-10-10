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
    await screen.findByText("No projects yet.");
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
