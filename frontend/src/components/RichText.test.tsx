import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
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

  it("leaves a plain sentence as one paragraph", () => {
    const { container } = render(<RichText text="We decided to use plywood." />);
    expect(container.querySelectorAll("p")).toHaveLength(1);
  });
});
