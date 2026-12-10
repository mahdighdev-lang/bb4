// The island's shape in each mode, and the hook that springs the shape from one to the next.
// The hook writes straight to the element's style on each frame, so React does not re-render
// sixty times a second.
import { type RefObject, useLayoutEffect, useRef } from "react";
import type { Notch } from "./bridge";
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
/** Room added at the pill's end (after the clock) for the focus countdown and the alarm bell, so
 *  they never take the lyrics' or the clock's space. */
const BUSY_EXTRA = 76;
const ALARM_EXTRA = 24;
/** Room for an agent at work: its mark and a word on the left, its time on the right. */
const WORKING_EXTRA = 112;
/** The small phone at the pill's end while the Tray's phone listener is on. */
const PHONE_EXTRA = 24;
/** The equalizer beside an agent's time (without an agent, the bars take the clock's place). */
const BARS_EXTRA = 36;
const restShapes = new Map<string, Shape>(); // one object per width, so the spring isn't restarted

export function shapeFor(mode: Mode, wide = false, busy = false, alarm = false, working = false, phone = false, bars = false): Shape {
  if (mode !== "rest") return SHAPES[mode];
  const width = (wide ? WIDE_REST : SHAPES.rest).width + (busy ? BUSY_EXTRA : 0) + (alarm ? ALARM_EXTRA : 0)
    + (working ? WORKING_EXTRA : 0) + (phone ? PHONE_EXTRA : 0) + (bars ? BARS_EXTRA : 0);
  const key = String(width);
  if (!restShapes.has(key)) restShapes.set(key, { ...SHAPES.rest, width });
  return restShapes.get(key)!;
}

/** Room on each side of a Mac's notch: the resting pill reaches this far past it, so the island
 *  reads as the notch grown wider instead of a second black shape beside it. */
export const NOTCH_MARGIN = 12;
const notched = new WeakMap<Shape, Map<string, Shape>>(); // one object per shape and notch (springs)

/**
 * The shape drawn around a Mac's camera notch (electron/mac.cjs): the notch's height is added on
 * top (the content sits below it, styles.css --notch), the body is never narrower than the notch
 * plus a margin, and the slide-up when hidden is lengthened so the taller shape still leaves the
 * screen. Without a notch (Windows, other Macs) the shape is returned as it is.
 */
export function withNotch(shape: Shape, notch: Notch | null | undefined): Shape {
  if (!notch || notch.top <= 0) return shape;
  const key = `${notch.top}x${notch.width}`;
  let byNotch = notched.get(shape);
  if (!byNotch) notched.set(shape, (byNotch = new Map()));
  let out = byNotch.get(key);
  if (!out) {
    out = {
      ...shape,
      width: shape.opacity > 0 ? Math.max(shape.width, notch.width + 2 * NOTCH_MARGIN) : shape.width,
      height: shape.height + notch.top,
      y: shape.y < 0 ? shape.y * (1 + notch.top / Math.max(1, shape.height)) : shape.y,
    };
    byNotch.set(key, out);
  }
  return out;
}

/** How far the inward curves reach beside the body, where the island meets the top edge. */
export const EAR = 14;

const n = (v: number) => Math.round(v * 100) / 100;

/**
 * The whole notch as one outline: the inward curve on the left, down the body, round the two
 * bottom corners, up, and the inward curve on the right. One shape, so there is no join between
 * the curves and the body to show as a line, and the browser smooths every curve. Coordinates
 * start at the left curve, which begins EAR px left of the body.
 */
export function notchPath(width: number, height: number, radius: number): string {
  const W = width + 2 * EAR;
  const r = Math.max(0, Math.min(radius, width / 2, height - EAR));
  const e = Math.min(EAR, height);
  return [
    "M 0 0",
    `L ${n(W)} 0`,
    `A ${e} ${e} 0 0 0 ${n(W - EAR)} ${e}`,            // right curve, bending in
    `L ${n(W - EAR)} ${n(height - r)}`,
    `A ${n(r)} ${n(r)} 0 0 1 ${n(W - EAR - r)} ${n(height)}`, // bottom-right corner
    `L ${n(EAR + r)} ${n(height)}`,
    `A ${n(r)} ${n(r)} 0 0 1 ${EAR} ${n(height - r)}`,      // bottom-left corner
    `L ${EAR} ${e}`,
    `A ${e} ${e} 0 0 0 0 0`,                          // left curve, bending in
    "Z",
  ].join(" ");
}

const KEYS = ["width", "height", "radius", "y", "opacity"] as const;
type Springs = Record<(typeof KEYS)[number], SpringState>;

/** The island's window (electron/main.cjs); the island is centred in it. */
export const WINDOW = { width: 800, height: 420 };

function apply(el: HTMLElement, s: Shape) {
  // never let the spring's overshoot pull the island away from the top edge
  const y = Math.min(0, s.y);
  el.style.width = `${s.width}px`;
  el.style.height = `${s.height}px`;
  el.style.setProperty("--radius", `${Math.max(0, s.radius)}px`);
  el.style.transform = `translate(-50%, ${y}px)`;
  el.style.opacity = String(Math.min(1, Math.max(0, s.opacity)));

  // the visible shape (Shell.tsx): its outline, and the glass wallpaper pinned to the screen
  const shell = el.querySelector<SVGSVGElement>("svg.shell");
  if (!shell) return;
  const W = n(s.width + 2 * EAR), H = n(s.height);
  shell.setAttribute("width", String(W));
  shell.setAttribute("height", String(H));
  shell.setAttribute("viewBox", `0 0 ${W} ${H}`);
  const d = notchPath(s.width, s.height, s.radius);
  shell.querySelectorAll("[data-notch]").forEach(p => p.setAttribute("d", d));
  const wallpaper = shell.querySelector("[data-backdrop]");
  if (wallpaper) {
    // the shell's left edge sits at (window centre - width/2 - EAR) in the window
    wallpaper.setAttribute("x", String(n(s.width / 2 + EAR - WINDOW.width / 2)));
    wallpaper.setAttribute("y", String(n(-y)));
  }
}

function reducedMotion(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function useMorph(ref: RefObject<HTMLElement | null>, target: Shape): void {
  const springs = useRef<Springs | null>(null);
  const frame = useRef(0);
  const drawn = useRef<Shape | null>(null);

  // React may have just made new shape elements (glass switched on, a wallpaper arrived): give
  // them the current outline straight away instead of waiting for the next movement
  useLayoutEffect(() => {
    if (ref.current && drawn.current) apply(ref.current, drawn.current);
  });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const at = (key: (typeof KEYS)[number]) => springs.current![key].value;
    const draw = (s: Shape) => {
      drawn.current = s;
      apply(el, s);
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
