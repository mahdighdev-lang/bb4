// Two glowing eyes. Their shape comes from eyelids inside an SVG mask: each mood slides and
// tilts the lids (see styles.css), which CSS animates with a springy curve. The glow follows the
// masked shape, so a squint glows as a squint.
import { useEffect, useId, useRef, useState } from "react";
import { bridge } from "./bridge";
import {
  BUSY_FLOURISHES, IDLE_FLOURISHES, type Mood, POKES_TO_ANGER, POKE_WINDOW_MS, SHAKE_WINDOW_MS,
  decideMood, isShaking, lookAt, nextBlink,
} from "./mood";
import { play } from "./sound";
import type { Mode } from "./state";

export interface EyesControl {
  mood: Mood;
  /** Shows a mood for a while, e.g. from the mood picker or a reaction elsewhere in the island.
   *  `say`: also make the mood's sound. */
  show(mood: Mood, ms: number, say?: boolean): void;
  poke(): void;
}

const DIZZY_MS = 2600;

/** The eyes' feelings, shared by every place the eyes are drawn. `watching`: a song or video is
 *  playing (you're there even when you don't touch anything). */
export function useEyes(mode: Mode, watching = false): EyesControl {
  const [now, setNow] = useState(() => Date.now());
  const lastMoveAt = useRef(Date.now());
  const pokes = useRef<number[]>([]);
  const [override, setOverride] = useState<{ mood: Mood; until: number }>();
  const swings = useRef<{ x: number; t: number }[]>([]);

  // Re-decide a few times a second; cheap, and it lets timed moods end by themselves.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);

  const show = (mood: Mood, ms: number, say = false) => {
    setOverride({ mood, until: Date.now() + ms });
    if (say) play(mood);
  };

  // Any keyboard or mouse input means you're there; shaking the mouse makes them dizzy.
  useEffect(() => bridge().onInput(() => { lastMoveAt.current = Date.now(); }), []);
  useEffect(() => bridge().onCursor(cursor => {
    const t = Date.now();
    lastMoveAt.current = t;
    swings.current = [...swings.current.filter(s => t - s.t <= SHAKE_WINDOW_MS), { x: cursor.x, t }];
    if (isShaking(swings.current, t)) {
      swings.current = [];
      setOverride(current => {
        if (current?.mood === "dizzy" && t < current.until) return current; // already spinning
        play("dizzy");
        return { mood: "dizzy", until: t + DIZZY_MS };
      });
    }
  }), []);

  // Opening the island is a small surprise.
  useEffect(() => {
    if (mode === "expanded") show("surprised", 450);
  }, [mode]);

  const input = { now, mode, lastMoveAt: lastMoveAt.current, pokes: pokes.current, watching };
  const mood = decideMood({ ...input, override });

  // Dozing off yawns; waking up from a real doze is a surprise (not leaving "Sleepy" in the picker).
  const natural = decideMood(input);
  const wasAsleep = useRef(natural === "sleepy");
  useEffect(() => {
    const asleep = natural === "sleepy";
    if (asleep && !wasAsleep.current) play("sleepy");
    if (wasAsleep.current && !asleep) {
      show("surprised", 700);
      play("wake");
    }
    wasAsleep.current = asleep;
  }, [natural]);

  // Now and then a little expression by itself: cheerful and more often while you're busy
  // (typing, moving the mouse, watching or listening), otherwise anything, now and then.
  const watchingRef = useRef(watching);
  watchingRef.current = watching;
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const later = () => {
      const busy = () => watchingRef.current || Date.now() - lastMoveAt.current < 10_000;
      timer = setTimeout(() => {
        const choices = busy() ? BUSY_FLOURISHES : IDLE_FLOURISHES;
        const pick = choices[Math.floor(Math.random() * choices.length)];
        setOverride(current => (current && Date.now() < current.until ? current : { mood: pick, until: Date.now() + 1800 }));
        later();
      }, busy() ? 9_000 + Math.random() * 9_000 : 25_000 + Math.random() * 25_000);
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
      const recent = pokes.current.filter(p => t - p < POKE_WINDOW_MS).length;
      play(recent === POKES_TO_ANGER ? "angry" : "poke"); // the poke that tips it over growls
      setNow(t);
    },
  };
}

export function Eyes({ control, size = "s" }: { control: EyesControl; size?: "s" | "m" | "l" }) {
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
