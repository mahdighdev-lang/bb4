import { describe, expect, it, vi } from "vitest";

describe("keeping settings on disk", () => {
  it("sends the island's settings to the file (also those already there), and nothing else", async () => {
    const saveSetting = vi.fn();
    localStorage.setItem("bb4-island-look", '{"hide":"always"}');
    window.bb4Island = { saveSetting } as unknown as typeof window.bb4Island;
    try {
      vi.resetModules();
      await import("./persist");
      expect(saveSetting).toHaveBeenCalledWith("bb4-island-look", '{"hide":"always"}');
      localStorage.setItem("bb4-island-sound", '{"on":true,"volume":0.3}');
      expect(saveSetting).toHaveBeenLastCalledWith("bb4-island-sound", '{"on":true,"volume":0.3}');
      localStorage.removeItem("bb4-island-sound");
      expect(saveSetting).toHaveBeenLastCalledWith("bb4-island-sound", null);
      saveSetting.mockClear();
      localStorage.setItem("someone-else", "x");
      expect(saveSetting).not.toHaveBeenCalled();
    } finally {
      delete window.bb4Island;
      localStorage.clear();
    }
  });
});
