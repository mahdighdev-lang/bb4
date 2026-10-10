import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { errorResponse, mockApi, project } from "../test/mockApi";
import { FoldersPanel } from "./FoldersPanel";

const folder = (over = {}) => ({
  id: 1,
  path: "E:\\Docs\\Rocket",
  project_id: null,
  created_at: "2026-01-01T00:00:00.000Z",
  last_scanned_at: "2026-01-02T00:00:00.000Z",
  file_count: 12,
  ...over,
});

const report = (over = {}) => ({
  added: 3, updated: 1, unchanged: 8, removed: 0, skipped_large: 0, skipped_binary: 0,
  skipped_links: 0, skipped_secret: 2, truncated: false, errors: [], files_indexed: 12, ...over,
});

describe("FoldersPanel", () => {
  it("lists granted folders with counts, and an empty state", async () => {
    mockApi({ "GET /api/folders": () => [folder()] });
    render(<FoldersPanel projects={[]} />);
    expect(await screen.findByText("E:\\Docs\\Rocket")).toBeInTheDocument();
    expect(screen.getByText(/12 file\(s\) indexed/)).toBeInTheDocument();
  });

  it("shows an empty state when nothing is granted", async () => {
    mockApi({ "GET /api/folders": () => [] });
    render(<FoldersPanel projects={[]} />);
    expect(await screen.findByText("You haven't shared any folders yet.")).toBeInTheDocument();
  });

  it("granting needs explicit confirmation; nothing is sent before it", async () => {
    let granted = false;
    const { calls } = mockApi({
      "GET /api/folders": () => (granted ? [folder()] : []),
      "POST /api/folders": () => {
        granted = true;
        return folder({ file_count: 0, last_scanned_at: null });
      },
      "POST /api/folders/1/scan": () => report(),
    });
    const user = userEvent.setup();
    render(<FoldersPanel projects={[]} />);
    await screen.findByText("You haven't shared any folders yet.");

    await user.type(screen.getByLabelText("Folder path"), "E:\\Docs\\Rocket");
    await user.click(screen.getByRole("button", { name: "Grant access…" }));

    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("E:\\Docs\\Rocket");
    expect(dialog).toHaveTextContent("never changed");
    expect(calls.some((c) => c.method === "POST")).toBe(false);

    await user.click(screen.getByRole("button", { name: "Grant and scan" }));
    await waitFor(() => expect(calls.some((c) => c.url === "/api/folders/1/scan")).toBe(true));
    expect(calls.find((c) => c.method === "POST" && c.url === "/api/folders")?.body).toEqual({
      path: "E:\\Docs\\Rocket",
      project_id: null,
    });
    expect(await screen.findByRole("status")).toHaveTextContent("3 added");
    expect(screen.getByRole("status")).toHaveTextContent("2 secret-looking");
  });

  it("cancelling the grant dialog sends nothing", async () => {
    const { calls } = mockApi({ "GET /api/folders": () => [] });
    const user = userEvent.setup();
    render(<FoldersPanel projects={[]} />);
    await user.type(await screen.findByLabelText("Folder path"), "E:\\x");
    await user.click(screen.getByRole("button", { name: "Grant access…" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(calls.filter((c) => c.method !== "GET")).toHaveLength(0);
  });

  it("shows server-side rejection reasons", async () => {
    mockApi({
      "GET /api/folders": () => [],
      "POST /api/folders": () => errorResponse(422, "A whole drive cannot be granted"),
    });
    const user = userEvent.setup();
    render(<FoldersPanel projects={[]} />);
    await user.type(await screen.findByLabelText("Folder path"), "E:\\");
    await user.click(screen.getByRole("button", { name: "Grant access…" }));
    await user.click(screen.getByRole("button", { name: "Grant and scan" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("A whole drive cannot be granted");
  });

  it("stopping access requires confirmation and states files are untouched", async () => {
    let present = true;
    const { calls } = mockApi({
      "GET /api/folders": () => (present ? [folder()] : []),
      "DELETE /api/folders/1": () => {
        present = false;
        return undefined;
      },
    });
    const user = userEvent.setup();
    render(<FoldersPanel projects={[]} />);
    await user.click(await screen.findByRole("button", { name: "Stop access…" }));
    const dialog = screen.getByRole("alertdialog");
    expect(dialog).toHaveTextContent("Nothing on disk is changed");
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    await user.click(screen.getByRole("button", { name: "Stop access" }));
    expect(await screen.findByText("You haven't shared any folders yet.")).toBeInTheDocument();
  });

  it("links a folder to a project", async () => {
    const { calls } = mockApi({
      "GET /api/folders": () => [folder()],
      "PATCH /api/folders/1": () => folder({ project_id: 7 }),
    });
    const user = userEvent.setup();
    render(<FoldersPanel projects={[project({ id: 7, name: "Rocket" })]} />);
    await user.selectOptions(await screen.findByLabelText(/Project for/), "Rocket");
    await waitFor(() =>
      expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ project_id: 7 }),
    );
  });

  it("reports an early-stopped scan and unreadable files", async () => {
    mockApi({
      "GET /api/folders": () => [folder()],
      "POST /api/folders/1/scan": () => report({ truncated: true, errors: ["a: PermissionError"] }),
    });
    const user = userEvent.setup();
    render(<FoldersPanel projects={[]} />);
    await user.click(await screen.findByRole("button", { name: "Scan now" }));
    const status = await screen.findByRole("status");
    expect(status).toHaveTextContent("stopped early");
    expect(status).toHaveTextContent("1 file(s) could not be read");
  });

  it("surfaces a scan failure (e.g. drive disconnected)", async () => {
    mockApi({
      "GET /api/folders": () => [folder()],
      "POST /api/folders/1/scan": () =>
        errorResponse(409, "The folder is not accessible right now"),
    });
    const user = userEvent.setup();
    render(<FoldersPanel projects={[]} />);
    await user.click(await screen.findByRole("button", { name: "Scan now" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("not accessible");
  });
});
