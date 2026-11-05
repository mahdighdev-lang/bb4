import { describe, expect, it } from "vitest";
import { goodbye, hello } from "./greetings";

describe("BB's words", () => {
  it("greets for the time of day and asks how you are", () => {
    expect(hello(new Date(2026, 10, 4, 8, 0), () => 0).title).toBe("Good morning!");
    expect(hello(new Date(2026, 10, 4, 14, 0), () => 0).title).toBe("Good afternoon!");
    expect(hello(new Date(2026, 10, 4, 19, 0), () => 0).title).toBe("Good evening!");
    expect(hello(new Date(2026, 10, 4, 2, 0), () => 0).sub).toBe("How are you doing?");
  });

  it("never says the same goodbye twice in a row", () => {
    const first = goodbye("shutdown", () => 0);
    const second = goodbye("shutdown", () => 0);
    expect(second.title).not.toBe(first.title);
  });

  it("has a goodbye for every power action, and for quitting BB4", () => {
    for (const a of ["sleep", "hibernate", "restart", "shutdown", "quit"] as const) {
      expect(goodbye(a).title.length).toBeGreaterThan(3);
    }
  });
});
