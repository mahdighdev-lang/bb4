import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Highlight } from "./highlight";

describe("Highlight", () => {
  it("wraps marked spans in <mark>", () => {
    render(<p data-testid="t"><Highlight text={"tested the ⟦nozzle⟧ design"} /></p>);
    const mark = screen.getByText("nozzle");
    expect(mark.tagName).toBe("MARK");
    expect(screen.getByTestId("t")).toHaveTextContent("tested the nozzle design");
  });

  it("never interprets stored text as HTML", () => {
    const { container } = render(
      <Highlight text={"<img src=x onerror=alert(1)> ⟦<b>hit</b>⟧"} />,
    );
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("b")).toBeNull();
    expect(container.textContent).toBe("<img src=x onerror=alert(1)> <b>hit</b>");
  });

  it("handles text without marks", () => {
    const { container } = render(<Highlight text="plain" />);
    expect(container.textContent).toBe("plain");
    expect(container.querySelector("mark")).toBeNull();
  });
});
