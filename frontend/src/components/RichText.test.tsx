import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { RichText, parseBlocks } from "./RichText";

describe("RichText", () => {
  it("renders lists and bold text as elements", () => {
    const { container } = render(
      <RichText text={"Here you go:\n\n- first **thing**\n- second\n\n1. one\n2. two"} />,
    );
    expect(container.querySelectorAll("ul li")).toHaveLength(2);
    expect(container.querySelectorAll("ol li")).toHaveLength(2);
    expect(container.querySelector("strong")?.textContent).toBe("thing");
  });

  it("never turns model text into HTML", () => {
    const { container } = render(<RichText text={'<img src=x onerror="alert(1)"> <script>x()</script>'} />);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("script")).toBeNull();
    expect(screen.getByText(/<img src=x/)).toBeTruthy();
  });

  it("keeps fenced code verbatim", () => {
    const blocks = parseBlocks("Run:\n```\na **b**\n- c\n```\nDone");
    expect(blocks.map((b) => b.kind)).toEqual(["p", "code", "p"]);
    expect(blocks[1]).toEqual({ kind: "code", text: "a **b**\n- c" });
  });

  it("copies the code of a block with its own button", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render(<RichText text={"Intro\n```python\nprint('hi')\n```\nOutro"} />);
    await userEvent.click(screen.getByRole("button", { name: "Copy code" }));
    expect(writeText).toHaveBeenCalledWith("print('hi')");
    expect(await screen.findByRole("button", { name: "Copied" })).toBeInTheDocument();
  });

  it("says so when copying isn't available", async () => {
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    render(<RichText text={"```\nx\n```"} />);
    await userEvent.click(screen.getByRole("button", { name: "Copy code" }));
    expect(await screen.findByRole("button", { name: "Couldn't copy" })).toBeInTheDocument();
  });

  it("leaves a plain sentence as one paragraph", () => {
    const { container } = render(<RichText text="We decided to use plywood." />);
    expect(container.querySelectorAll("p")).toHaveLength(1);
  });
});
