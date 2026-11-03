// Six bars that dance to whatever the PC plays. Heights are written straight to the bars' style
// every frame (no React re-render); in silence they settle into six dots.
import { type RefObject, useEffect, useRef } from "react";
import { BANDS, type Meter } from "./levels";

const DOT = 0.2; // a bar's smallest height as a share of its full height: a round dot

export function Equalizer({ meter, size = "s" }: { meter: RefObject<Meter>; size?: "s" | "m" }) {
  const bars = useRef<(HTMLSpanElement | null)[]>([]);

  useEffect(() => {
    if (typeof requestAnimationFrame !== "function") return;
    let frame = 0;
    const draw = () => {
      const shown = meter.current.shown;
      bars.current.forEach((bar, i) => {
        if (bar) bar.style.transform = `scaleY(${DOT + (1 - DOT) * shown[i]})`;
      });
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [meter]);

  return (
    <span className={`eq ${size}`} aria-hidden="true" data-testid="equalizer">
      {Array.from({ length: BANDS }, (_, i) => (
        <span key={i} className="bar" ref={el => { bars.current[i] = el; }} />
      ))}
    </span>
  );
}
