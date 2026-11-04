import { describe, expect, it } from "vitest";
import { fileSize, newArrivals, stopsIn } from "./tray";

describe("tray", () => {
  it("finds the files that just came from the phone", () => {
    const old = [{ name: "a.jpg", size: 1, at: 1 }];
    expect(newArrivals(null, old)).toEqual([]); // the first look isn't news
    expect(newArrivals(old, old)).toEqual([]);
    const now = [{ name: "b.jpg", size: 2, at: 2 }, ...old];
    expect(newArrivals(old, now).map(f => f.name)).toEqual(["b.jpg"]);
    // the same name again later is a new file (BB4 saves it as "a (2).jpg" anyway)
    expect(newArrivals(old, [{ name: "a.jpg", size: 1, at: 9 }]).length).toBe(1);
  });

  it("writes sizes and the time left", () => {
    expect(fileSize(512)).toBe("512 B");
    expect(fileSize(2048)).toBe("2 KB");
    expect(fileSize(2_400_000)).toBe("2.3 MB");
    expect(fileSize(5 * 1024 ** 3)).toBe("5.0 GB");
    expect(fileSize(null)).toBe("");
    expect(stopsIn(552)).toBe("9:12");
    expect(stopsIn(5)).toBe("0:05");
    expect(stopsIn(null)).toBe("");
  });
});
