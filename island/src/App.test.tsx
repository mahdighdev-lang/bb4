import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Island } from "./App";

const bridge = { setInteractive: vi.fn(), setFocused: vi.fn(), onCursor: vi.fn(() => () => {}) };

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
    expect(island().style.width).toBe("190px");
    await open(user);
    await act(() => new Promise(r => setTimeout(r, 1200)));
    expect(island().style.width).toBe("680px");
  });
});

describe("Eyes", () => {
  const eyes = () => screen.getByRole("img", { name: /BB4's eyes/ });

  beforeEach(() => {
    window.bb4Island = bridge;
    bridge.onCursor.mockClear();
  });

  it("are always on the pill, calm at first, and happy when you hover", async () => {
    const user = userEvent.setup();
    render(<Island />);
    expect(eyes()).toHaveAttribute("data-mood", "neutral");
    await user.hover(island());
    expect(eyes()).toHaveAttribute("data-mood", "happy");
  });

  it("try every mood from the Home page", async () => {
    const user = userEvent.setup();
    render(<Island />);
    await open(user);
    await user.click(screen.getByRole("button", { name: "Angry" }));
    expect(eyes()).toHaveAttribute("data-mood", "angry");
    await user.click(screen.getByRole("button", { name: "Love" }));
    expect(eyes()).toHaveAttribute("data-mood", "love");
    expect(screen.getByRole("button", { name: "Love" })).toHaveAttribute("aria-pressed", "true");
  });

  it("get angry when poked again and again", async () => {
    const user = userEvent.setup();
    render(<Island />);
    await open(user);
    for (let i = 0; i < 4; i++) await user.click(eyes());
    expect(eyes()).toHaveAttribute("data-mood", "angry");
  });

  it("follow the cursor", () => {
    render(<Island />);
    const listeners = bridge.onCursor.mock.calls.map(call => (call as unknown as [(p: { x: number; y: number }) => void])[0]);
    act(() => listeners.forEach(l => l({ x: 5000, y: 0 })));
    const look = eyes().querySelector<SVGGElement>(".look")!;
    expect(look.style.transform).toMatch(/translate\(3\.\d+px/);
  });
});
