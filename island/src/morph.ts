// The island's shape in each mode, and the hook that springs the shape from one to the next.
// The hook writes straight to the element's style on each frame, so React does not re-render
// sixty times a second.
import { type RefObject, useLayoutEffect, useRef } from "react";
import type { Mode } from "./state";
import { type SpringState, settled, step } from "./spring";

export interface Shape {
  width: number;
  height: number;
  radius: number;  // of the bottom corners; the top is joined to the screen's edge like a notch
  y: number;       // 0 = attached to the top of the screen; negative = slid up out of sight
  opacity: number;
}

export const SHAPES: Record<Mode, Shape> = {
  // slides up into the screen's edge while it shrinks and fades
  hidden: { width: 130, height: 26, radius: 13, y: -40, opacity: 0 },
  rest: { width: 190, height: 34, radius: 17, y: 0, opacity: 1 },
  peek: { width: 360, height: 70, radius: 28, y: 0, opacity: 1 },
  expanded: { width: 680, height: 370, radius: 36, y: 0, opacity: 1 },
};

/** The resting pill while a song with timed lyrics plays: wide enough for a line, and it keeps
 *  this width for the whole song so nothing jumps between lines. */
const WIDE_REST: Shape = { ...SHAPES.rest, width: 400 };

export function shapeFor(mode: Mode, wide = false): Shape {
  return wide && mode === "rest" ? WIDE_REST : SHAPES[mode];
}

const KEYS = ["width", "height", "radius", "y", "opacity"] as const;
type Springs = Record<(typeof KEYS)[number], SpringState>;

function apply(el: HTMLElement, s: Shape) {
  el.style.width = `${s.width}px`;
  el.style.height = `${s.height}px`;
  el.style.setProperty("--radius", `${Math.max(0, s.radius)}px`);
  // never let the spring's overshoot pull the island away from the top edge
  el.style.transform = `translate(-50%, ${Math.min(0, s.y)}px)`;
  el.style.opacity = String(Math.min(1, Math.max(0, s.opacity)));
}

function reducedMotion(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** `onFrame`: told the shape drawn on every frame (the glass look cuts the window to it). */
export function useMorph(ref: RefObject<HTMLElement | null>, target: Shape, onFrame?: (shape: Shape) => void): void {
  const springs = useRef<Springs | null>(null);
  const frame = useRef(0);
  const report = useRef(onFrame);
  report.current = onFrame;

  // a new listener (glass switched on) hears the current shape straight away
  useLayoutEffect(() => {
    const s = springs.current;
    if (onFrame && s) {
      onFrame({ width: s.width.value, height: s.height.value, radius: s.radius.value, y: s.y.value, opacity: s.opacity.value });
    }
  }, [onFrame]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const at = (key: (typeof KEYS)[number]) => springs.current![key].value;
    const draw = (s: Shape) => {
      apply(el, s);
      report.current?.(s);
    };

    if (!springs.current || reducedMotion() || typeof requestAnimationFrame !== "function") {
      springs.current = Object.fromEntries(KEYS.map(k => [k, { value: target[k], velocity: 0 }])) as Springs;
      draw(target);
      return;
    }

    let last = performance.now();
    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      let done = true;
      for (const key of KEYS) {
        const next = step(springs.current![key], target[key], dt);
        springs.current![key] = next;
        if (!settled(next, target[key], key === "opacity" ? 0.005 : 0.1)) done = false;
      }
      if (done) {
        for (const key of KEYS) springs.current![key] = { value: target[key], velocity: 0 };
        draw(target);
        return;
      }
      draw({ width: at("width"), height: at("height"), radius: at("radius"), y: at("y"), opacity: at("opacity") });
      frame.current = requestAnimationFrame(tick);
    };
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame.current);
  }, [ref, target]);
}
