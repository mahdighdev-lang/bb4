import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Island } from "./App";

const bridge = { setInteractive: vi.fn(), setFocused: vi.fn() };

function island() {
  return document.querySelector<HTMLElement>(".island")!;
}

// A real mouse always hovers first, which turns the pill into the peek before the click lands.
async function open(user: ReturnType<typeof userEvent.setup>) {
  await user.hover(island());
  await user.click(screen.getByRole("button", { name: "Open BB4 Island" }));
}

describe("Island", () => {
  beforeEach(() => {
    window.bb4Island = bridge;
    bridge.setInteractive.mockClear();
    bridge.setFocused.mockClear();
  });

  it("rests as a pill showing the time", () => {
    render(<Island />);
    expect(island()).toHaveAttribute("data-mode", "rest");
    expect(screen.getByRole("button", { name: "Open BB4 Island" })).toHaveTextContent(/\d{1,2}:\d{2}/);
  });

  it("takes clicks only while the pointer is over it, and peeks meanwhile", async () => {
    const user = userEvent.setup();
    render(<Island />);
    await user.hover(island());
    expect(bridge.setInteractive).toHaveBeenLastCalledWith(true);
    expect(island()).toHaveAttribute("data-mode", "peek");
    expect(screen.getByText("Click to open")).toBeInTheDocument();
    await user.unhover(island());
    expect(bridge.setInteractive).toHaveBeenLastCalledWith(false);
    expect(island()).toHaveAttribute("data-mode", "rest");
  });

  it("opens with its pages on click and takes focus", async () => {
    const user = userEvent.setup();
    render(<Island />);
    await open(user);
    expect(island()).toHaveAttribute("data-mode", "expanded");
    expect(bridge.setFocused).toHaveBeenLastCalledWith(true);
    expect(screen.getAllByRole("tab")).toHaveLength(8);
    expect(screen.getByRole("tab", { name: "Home" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Home");
  });

  it("switches pages", async () => {
    const user = userEvent.setup();
    render(<Island />);
    await open(user);
    await user.click(screen.getByRole("tab", { name: "Music" }));
    expect(screen.getByRole("tab", { name: "Music" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel")).toHaveTextContent(/lyrics/i);
  });

  it("closes on Escape, on the close button and when it loses focus", async () => {
    const user = userEvent.setup();
    render(<Island />);

    await open(user);
    await user.keyboard("{Escape}");
    expect(island()).toHaveAttribute("data-mode", "rest");
    expect(bridge.setFocused).toHaveBeenLastCalledWith(false);

    await open(user);
    await user.click(screen.getByRole("button", { name: "Close the island" }));
    expect(island()).toHaveAttribute("data-mode", "rest");

    await open(user);
    act(() => {
      fireEvent.blur(window);
    });
    expect(island()).toHaveAttribute("data-mode", "rest");
  });

  it("draws its shape at the mode's size", async () => {
    const user = userEvent.setup();
    render(<Island />);
    // jsdom has no reduced-motion setting or real frames here, so the shape is applied directly
    expect(island().style.width).toBe("200px");
    await open(user);
    await act(() => new Promise(r => setTimeout(r, 1200)));
    expect(island().style.width).toBe("680px");
  });
});
