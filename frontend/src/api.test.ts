import { describe, expect, it } from "vitest";
import { api, ApiError } from "./api";
import { errorResponse, mockApi } from "./test/mockApi";

describe("api client", () => {
  it("deleteProject sends DELETE with confirm=true", async () => {
    const { calls } = mockApi({ "DELETE /api/projects/5": () => undefined });
    await expect(api.deleteProject(5)).resolves.toBeUndefined();
    expect(calls[0]).toMatchObject({ method: "DELETE", url: "/api/projects/5?confirm=true" });
  });

  it("surfaces a string detail as the error message", async () => {
    mockApi({ "GET /api/projects/9": () => errorResponse(404, "Project 9 not found") });
    const err = await api.getProject(9).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 404, message: "Project 9 not found" });
  });

  it("joins schema validation messages", async () => {
    mockApi({
      "POST /api/projects": () =>
        errorResponse(422, [{ msg: "String should have at most 400 characters" }, { msg: "x" }]),
    });
    await expect(api.createProject("a")).rejects.toThrow(
      "String should have at most 400 characters; x",
    );
  });

  it("reports an unreachable backend in plain language", async () => {
    const { fn } = mockApi({});
    fn.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(api.listProjects()).rejects.toMatchObject({
      status: 0,
      message: expect.stringContaining("Cannot reach"),
    });
  });

  it("url-encodes the search query", async () => {
    const { calls } = mockApi({ "GET /api/search": () => [] });
    await api.search("a&b c");
    expect(calls[0].url).toBe("/api/search?q=a%26b%20c&limit=8");
  });
});
