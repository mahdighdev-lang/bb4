// Two glowing eyes. Their shape comes from eyelids inside an SVG mask: each mood slides and
// tilts the lids (see styles.css), which CSS animates with a springy curve. The glow follows the
// masked shape, so a squint glows as a squint.
import { useEffect, useId, useRef, useState } from "react";
import { bridge } from "./bridge";
import { type Mood, IDLE_FLOURISHES, decideMood, lookAt, nextBlink } from "./mood";
import type { Mode } from "./state";

export interface EyesControl {
  mood: Mood;
  /** Shows a mood for a while, e.g. from the mood picker or a reaction elsewhere in the island. */
  show(mood: Mood, ms: number): void;
  poke(): void;
}

/** The eyes' feelings, shared by every place the eyes are drawn. */
export function useEyes(mode: Mode): EyesControl {
  const [now, setNow] = useState(() => Date.now());
  const lastMoveAt = useRef(Date.now());
  const pokes = useRef<number[]>([]);
  const [override, setOverride] = useState<{ mood: Mood; until: number }>();

  // Re-decide a few times a second; cheap, and it lets timed moods end by themselves.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);

  useEffect(() => bridge().onCursor(() => { lastMoveAt.current = Date.now(); }), []);

  const show = (mood: Mood, ms: number) => setOverride({ mood, until: Date.now() + ms });

  // Opening the island is a small surprise.
  useEffect(() => {
    if (mode === "expanded") show("surprised", 450);
  }, [mode]);

  const input = { now, mode, lastMoveAt: lastMoveAt.current, pokes: pokes.current };
  const mood = decideMood({ ...input, override });

  // Waking up from a real doze is a surprise too (not leaving "Sleepy" in the mood picker).
  const natural = decideMood(input);
  const wasAsleep = useRef(natural === "sleepy");
  useEffect(() => {
    if (wasAsleep.current && natural !== "sleepy") show("surprised", 700);
    wasAsleep.current = natural === "sleepy";
  }, [natural]);

  // Now and then a little expression by itself.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const later = () => {
      timer = setTimeout(() => {
        const pick = IDLE_FLOURISHES[Math.floor(Math.random() * IDLE_FLOURISHES.length)];
        setOverride(current => (current && Date.now() < current.until ? current : { mood: pick, until: Date.now() + 1800 }));
        later();
      }, 25_000 + Math.random() * 25_000);
    };
    later();
    return () => clearTimeout(timer);
  }, []);

  return {
    mood,
    show,
    poke() {
      const t = Date.now();
      pokes.current = [...pokes.current.filter(p => t - p < 10_000), t];
      setNow(t);
    },
  };
}

export function Eyes({ control, size = "s" }: { control: EyesControl; size?: "s" | "m" }) {
  const id = useId().replace(/:/g, "");
  const ref = useRef<SVGSVGElement>(null);
  const [blink, setBlink] = useState(false);
  const [look, setLook] = useState({ x: 0, y: 0 });
  const lastCursorAt = useRef(0);

  // Blinking: uneven pauses, sometimes twice. Asleep, the lids are down anyway.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const close = (then: () => void) => {
      setBlink(true);
      timer = setTimeout(() => { setBlink(false); then(); }, 120);
    };
    const schedule = () => {
      const { delay, double } = nextBlink();
      timer = setTimeout(() => close(() => {
        if (double) timer = setTimeout(() => close(schedule), 140);
        else schedule();
      }), delay);
    };
    schedule();
    return () => clearTimeout(timer);
  }, []);

  // Following the cursor anywhere on screen (main.cjs reports it relative to this window).
  useEffect(() => bridge().onCursor(cursor => {
    lastCursorAt.current = Date.now();
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    setLook(lookAt({ x: box.left + box.width / 2, y: box.top + box.height / 2 }, cursor));
  }), []);

  // When the cursor rests, the eyes wander a little by themselves.
  useEffect(() => {
    const t = setInterval(() => {
      if (Date.now() - lastCursorAt.current < 4000) return;
      setLook({ x: (Math.random() * 2 - 1) * 3, y: (Math.random() * 2 - 1) * 1.8 });
    }, 2600);
    return () => clearInterval(t);
  }, []);

  const eye = (side: "left" | "right", x: number) => (
    <g className={`eye ${side}`}>
      <mask id={`${id}-${side}`} maskUnits="userSpaceOnUse" x="-10" y="-30" width="64" height="90">
        <rect x="-10" y="-30" width="64" height="90" fill="#fff" />
        <rect className="lid top" x={x - 5} y={-21} width={22} height={24} fill="#000" />
        <ellipse className="lid bottom" cx={x + 6} cy={36} rx={11} ry={10} fill="#000" />
      </mask>
      <g className="shape" mask={`url(#${id}-${side})`}>
        <rect className="ball" x={x} y={4} width={12} height={20} rx={6} fill="currentColor" />
      </g>
    </g>
  );

  return (
    <svg
      ref={ref}
      className={`eyes ${size}${blink ? " blink" : ""}`}
      data-mood={control.mood}
      viewBox="0 0 44 28"
      role="img"
      aria-label={`BB4's eyes, feeling ${control.mood}`}
      onClick={() => control.poke()}
    >
      <g className="look" style={{ transform: `translate(${look.x}px, ${look.y}px)` }}>
        {eye("left", 4)}
        {eye("right", 28)}
      </g>
    </svg>
  );
}
