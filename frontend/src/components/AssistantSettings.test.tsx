import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { errorResponse, mockApi } from "../test/mockApi";
import { AssistantSettings } from "./AssistantSettings";

const status = (over = {}) => ({
  provider: "ollama",
  base_url: "http://127.0.0.1:11434",
  reachable: true,
  model: "llama3.2:3b",
  model_installed: true,
  installed_models: ["llama3.2:3b", "qwen2.5:3b"],
  error: null,
  ...over,
});

describe("AssistantSettings", () => {
  it("shows ready state with installed models", async () => {
    mockApi({ "GET /api/llm/status": () => status() });
    render(<AssistantSettings />);
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Ready to go: llama3.2:3b is installed and Ollama is running.",
    );
    expect(screen.getByText(/Installed models: llama3.2:3b, qwen2.5:3b/)).toBeInTheDocument();
    expect(screen.getByLabelText("Model name")).toHaveValue("llama3.2:3b");
  });

  it("explains how to fix a missing model", async () => {
    mockApi({
      "GET /api/llm/status": () =>
        status({
          model_installed: false,
          installed_models: [],
          error: "Model 'llama3.2:3b' is not installed. Run: ollama pull llama3.2:3b",
        }),
    });
    render(<AssistantSettings />);
    expect(await screen.findByRole("status")).toHaveTextContent("ollama pull llama3.2:3b");
  });

  it("explains an unreachable server and can re-check", async () => {
    let up = false;
    const { calls } = mockApi({
      "GET /api/llm/status": () =>
        up
          ? status()
          : status({
              reachable: false,
              model_installed: false,
              installed_models: [],
              error: "Ollama is not reachable at http://127.0.0.1:11434 (ConnectError)",
            }),
    });
    const user = userEvent.setup();
    render(<AssistantSettings />);
    expect(await screen.findByRole("status")).toHaveTextContent("not reachable");
    up = true;
    await user.click(screen.getByRole("button", { name: "Check again" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Ready"));
    expect(calls.filter((c) => c.url === "/api/llm/status")).toHaveLength(2);
  });

  it("saves the chosen model", async () => {
    const { calls } = mockApi({
      "GET /api/llm/status": () => status(),
      "PUT /api/llm/model": () => status({ model: "qwen2.5:3b" }),
    });
    const user = userEvent.setup();
    render(<AssistantSettings />);
    const input = await screen.findByLabelText("Model name");
    await user.clear(input);
    await user.type(input, "qwen2.5:3b");
    await user.click(screen.getByRole("button", { name: "Use this model" }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === "PUT")?.body).toEqual({ model: "qwen2.5:3b" }),
    );
    expect(await screen.findByRole("status")).toHaveTextContent("Ready to go: qwen2.5:3b");
  });

  it("shows validation errors from the server", async () => {
    mockApi({
      "GET /api/llm/status": () => status(),
      "PUT /api/llm/model": () => errorResponse(422, "model must look like 'name' or 'name:tag'"),
    });
    const user = userEvent.setup();
    render(<AssistantSettings />);
    const input = await screen.findByLabelText("Model name");
    await user.clear(input);
    await user.type(input, "bad name");
    await user.click(screen.getByRole("button", { name: "Use this model" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("model must look like");
  });

  it("disables saving a blank model", async () => {
    mockApi({ "GET /api/llm/status": () => status() });
    const user = userEvent.setup();
    render(<AssistantSettings />);
    await user.clear(await screen.findByLabelText("Model name"));
    expect(screen.getByRole("button", { name: "Use this model" })).toBeDisabled();
  });
});
