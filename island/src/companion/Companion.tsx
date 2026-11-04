// BB out of the notch: a small dark body with the island's eyes and two little wings. It comes
// out of the pill, flies about while you're away, dances to the music, sleeps in a corner, and
// carries Tray files off the screen's edge and back. The island's page decides what BB does
// (brain.ts); this flies it there, a frame at a time, with flight.ts.
import { useEffect, useMemo, useRef, useState } from "react";
import { type EyesControl, Eyes } from "../Eyes";
import type { Mood } from "../mood";
import type { BBMode } from "./brain";
import {
  type Area, type Body, type Vec, SIZE, arrived, avoid, bed, nextWaypoint, offscreen, step, tilt,
} from "./flight";

export interface CompanionApi {
  onState(listener: (s: { mode: BBMode; home: Vec; area: Area }) => void): () => void;
  onBeat(listener: (beat: { strength: number; interval: number; predicted: boolean }) => void): () => void;
  home(): void;
  done(errand: string): void;
}

declare global {
  interface Window {
    bb4Companion?: CompanionApi;
  }
}

const offline: CompanionApi = { onState: () => () => {}, onBeat: () => () => {}, home() {}, done() {} };

// How BB flies in each mode: top speed (px/s) and eagerness.
const PACE: Record<string, [number, number]> = {
  wander: [150, 2.5], dance: [220, 4], home: [420, 7], errand: [460, 7], skip: [700, 10], bed: [130, 2.5],
};

/** Each mode in steps: where to go next, and what to do on arrival. */
type Leg = "out" | "wander" | "hover" | "dance" | "to-bed" | "asleep" | "away-edge" | "at-edge" | "back" | "press" | "home" | "demand";

/** The bigger moves, in turn, one on the first beat of every 8 (in beats: how long each lasts). */
export const MOVES = ["hop", "twerk", "spin", "wiggle", "twerk"] as const;
const MOVE_BEATS: Record<(typeof MOVES)[number], number> = { hop: 1, twerk: 4, spin: 2, wiggle: 2 };

function useMood(): EyesControl {
  const [mood, setMood] = useState<Mood>("happy");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const base = useRef<Mood>("happy");
  return useMemo(() => ({
    mood,
    show(m: Mood, ms: number) {
      clearTimeout(timer.current);
      setMood(m);
      timer.current = setTimeout(() => setMood(base.current), ms);
    },
    poke() {},
    // not part of EyesControl: the mood BB returns to
    set base(m: Mood) {
      base.current = m;
      setMood(m);
    },
  }) as EyesControl & { base: Mood }, [mood]);
}

export function Companion({ api = window.bb4Companion ?? offline }: { api?: CompanionApi }) {
  const el = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const butt = useRef<HTMLSpanElement>(null);
  const [wants, setWants] = useState(false); // the music note over its head: "music, please!"
  const eyes = useMood();
  const eyesRef = useRef(eyes);
  eyesRef.current = eyes;
  const [carrying, setCarrying] = useState(false);
  const [look, setLook] = useState<"flying" | "hovering" | "asleep" | "hidden">("hidden");

  // the flight, kept outside React (it changes every frame)
  const sim = useRef({
    mode: "home" as BBMode, home: { x: 0, y: 0 }, area: { width: 1920, height: 1080 },
    body: { pos: { x: 0, y: 0 }, vel: { x: 0, y: 0 } } as Body, target: { x: 0, y: 0 } as Vec,
    leg: "home" as Leg, until: 0, pointer: null as Vec | null, running: false, out: false, nextMove: 0,
    beats: 0, moveUntil: 0, moveIndex: 0,
  });

  useEffect(() => {
    const s = sim.current;
    let frame = 0;
    let last = performance.now();
    const node = () => el.current;

    const draw = () => {
      const n = node();
      if (!n) return;
      const { x, y } = s.body.pos;
      n.style.transform = `translate3d(${x - SIZE / 2}px, ${y - SIZE / 2}px, 0) rotate(${tilt(s.body.vel)}deg)`;
    };

    const go = (leg: Leg, target: Vec, waitMs = 0) => {
      s.leg = leg;
      s.target = target;
      s.until = performance.now() + waitMs;
    };

    const move = (name: "hop" | "spin" | "wiggle" | "press" | "pop" | "land", ms = 700) => {
      const frames: Record<string, Keyframe[]> = {
        hop: [{ transform: "translateY(0)" }, { transform: "translateY(-34px) scale(1.05, 0.95)" }, { transform: "translateY(0)" }],
        spin: [{ transform: "rotate(0)" }, { transform: "rotate(360deg)" }],
        wiggle: [0, -14, 12, -10, 8, 0].map(r => ({ transform: `rotate(${r}deg)` })),
        press: [{ transform: "scale(1)" }, { transform: "scale(0.8, 0.72) translateY(6px)" }, { transform: "scale(1)" }],
        pop: [{ transform: "scale(0.5)", opacity: 0.4 }, { transform: "scale(1.08)", opacity: 1 }, { transform: "scale(1)" }],
        land: [{ transform: "scale(1)", opacity: 1 }, { transform: "scale(0.55)", opacity: 0 }],
      };
      return inner.current?.animate(frames[name], { duration: ms, easing: "cubic-bezier(0.34, 1.4, 0.64, 1)", fill: name === "land" ? "forwards" : "none" });
    };

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const b = s.body;
      const pace = PACE[
        s.leg === "wander" || s.leg === "hover" ? "wander" : s.leg === "dance" || s.leg === "demand" ? "dance" : s.leg === "to-bed" ? "bed"
          : s.leg === "press" ? "skip" : s.mode === "skip" && s.leg === "home" ? "skip"
            : s.leg === "away-edge" || s.leg === "back" ? "errand" : "home"
      ];
      // out of your pointer's way, except on the way into the notch or off the edge
      const target = s.leg === "home" || s.leg === "away-edge" || s.leg === "back" || s.leg === "press"
        ? s.target : avoid(s.target, b.pos, s.pointer, s.area);
      s.body = step(b, target, dt, pace[0], pace[1]);
      draw();

      if (arrived(s.body, s.target, s.leg === "wander" || s.leg === "dance" ? 12 : 4) && now >= s.until) {
        switch (s.leg) {
          case "wander":
            setLook("hovering");
            go("hover", s.body.pos, 1800 + Math.random() * 2600);
            if (Math.random() < 0.35) eyesRef.current.show(Math.random() < 0.5 ? "curious" : "suspicious", 1600);
            break;
          case "hover":
            setLook("flying");
            go("wander", nextWaypoint(s.area, s.body.pos, s.pointer));
            break;
          case "dance": // on the spot; the moves come with the beats (onBeat below)
          case "demand":
            setLook("hovering");
            break;
          case "to-bed":
            setLook("asleep");
            go("asleep", s.body.pos);
            eyesRef.current.show("sleepy", 86_400_000);
            s.running = false; // nothing moves while BB sleeps
            return;
          case "away-edge": // off the screen's edge: drop off or pick up the file
            go("at-edge", s.body.pos, 650);
            break;
          case "at-edge":
            setCarrying(s.mode === "fetch");
            setLook("flying");
            go("back", s.home);
            break;
          case "back":
          case "press":
            if (s.leg === "back") eyesRef.current.show(s.mode === "fetch" ? "love" : "happy", 1800);
            else move("press", 320);
            setCarrying(false);
            api.done(s.mode);
            go("hover", s.body.pos, 400);
            break;
          case "home": // into the notch: BB shrinks into the pill's eyes and the window goes away
            setLook("hidden");
            move("land", 220)?.finished.then(() => api.home()).catch(() => api.home());
            s.out = false;
            s.running = false;
            return;
        }
      }
      frame = requestAnimationFrame(tick);
    };

    const run = () => {
      if (s.running) return;
      s.running = true;
      last = performance.now();
      frame = requestAnimationFrame(tick);
    };

    const offState = api.onState(({ mode, home, area }) => {
      s.home = home;
      s.area = area;
      const was = s.mode;
      s.mode = mode;
      if (!s.out && mode !== "home") { // coming out of the notch
        s.out = true;
        s.body = { pos: { ...home }, vel: { x: 0, y: 30 } };
        draw();
        inner.current?.getAnimations().forEach(a => a.cancel());
        move("pop", 420);
      }
      if (mode === was && s.running) return;
      const mood = eyesRef.current as EyesControl & { base: Mood };
      setLook("flying");
      if (mode !== "send") setCarrying(false); // a new plan: whatever it held is put down
      setWants(mode === "demand");
      switch (mode) {
        case "home":
          mood.base = "happy";
          go("home", home);
          break;
        case "away":
          mood.base = "happy";
          go("wander", nextWaypoint(area, s.body.pos, s.pointer));
          break;
        case "dance":
          mood.base = "happy";
          go("dance", { x: area.width / 2 + (Math.random() - 0.5) * area.width * 0.3, y: area.height * 0.62 });
          s.beats = 0;
          break;
        case "sleep":
          mood.base = "sleepy";
          go("to-bed", bed(area));
          break;
        case "demand": // "Dance, BB!" with no music: out, cross, a note over its head
          mood.base = "angry";
          go("demand", { x: Math.min(area.width - 60, home.x + 40), y: home.y + 130 });
          setTimeout(() => inner.current?.animate(
            [0, -7, 7, -6, 6, -3, 0].map(x => ({ translate: `${x}px 0` })), { duration: 520, easing: "ease-in-out" }), 700);
          break;
        case "fetch":
          setCarrying(false);
          go("away-edge", offscreen(s.body.pos, area));
          break;
        case "send":
          setCarrying(true); // it grabs the file from the notch
          go("away-edge", offscreen(s.body.pos, area));
          break;
        case "skip":
          go("press", home);
          break;
      }
      run();
    });

    // its eyes follow the cursor (Eyes.tsx); BB itself moves out of the pointer's way
    const offCursor = window.bb4Island?.onCursor?.((p: Vec) => {
      s.pointer = p;
      if (s.leg === "asleep") return; // asleep: it doesn't notice (any input brings it home anyway)
      if (s.out) run();
    }) ?? (() => {});

    // A beat (only while it dances on its spot): every beat a groove, a sway to alternating sides
    // with a squash; on the first beat of every 8 a bigger move, timed to the tempo.
    const offBeat = api.onBeat(({ strength, interval }) => {
      const body = inner.current;
      if (s.mode !== "dance" || s.leg !== "dance" || !body) return;
      const now = performance.now();
      s.beats++;
      if (now < s.moveUntil) return; // a bigger move is still going
      if (s.beats % 8 === 1 && s.beats > 1) {
        const name = MOVES[s.moveIndex++ % MOVES.length];
        const ms = interval * MOVE_BEATS[name];
        s.moveUntil = now + ms - 40;
        dance(name, ms, interval);
        return;
      }
      const side = s.beats % 2 ? 1 : -1;
      const drop = 3 + strength * 7;
      body.animate([
        { translate: "0 0", rotate: "0deg", scale: "1 1" },
        { translate: `${side * 7}px ${drop}px`, rotate: `${side * 8}deg`, scale: "1.07 0.9", offset: 0.35 },
        { translate: "0 0", rotate: "0deg", scale: "1 1" },
      ], { duration: Math.min(560, interval * 0.9), easing: "cubic-bezier(0.3, 1.3, 0.6, 1)" });
    });

    // the bigger moves, each `ms` long (whole beats of the song)
    const dance = (name: (typeof MOVES)[number], ms: number, beat: number) => {
      const body = inner.current;
      if (!body) return;
      const ease = "cubic-bezier(0.34, 1.4, 0.64, 1)";
      if (name === "hop") {
        body.animate([{ translate: "0 0", scale: "1 1" }, { translate: "0 4px", scale: "1.12 0.85", offset: 0.15 },
          { translate: "0 -42px", scale: "0.92 1.1", offset: 0.55 }, { translate: "0 0", scale: "1.1 0.88", offset: 0.88 },
          { translate: "0 0", scale: "1 1" }], { duration: ms, easing: "ease-in-out" });
      } else if (name === "spin") {
        body.animate([{ rotate: "0deg", scale: "1 1" }, { rotate: "200deg", scale: "0.9 0.9", offset: 0.5 }, { rotate: "360deg", scale: "1 1" }],
          { duration: ms, easing: ease });
      } else if (name === "wiggle") {
        const steps = Math.max(4, Math.round(ms / (beat / 2)));
        body.animate(Array.from({ length: steps + 1 }, (_, i) => ({
          rotate: `${i === 0 || i === steps ? 0 : i % 2 ? 14 : -14}deg`, translate: `${i % 2 ? 5 : -5}px 0` })),
        { duration: ms, easing: "ease-in-out" });
      } else {
        // twerk: it leans forward and shakes its butt twice a beat
        body.animate([{ rotate: "0deg", translate: "0 0" }, { rotate: "-22deg", translate: "0 10px", offset: 0.12 },
          { rotate: "-22deg", translate: "0 10px", offset: 0.88 }, { rotate: "0deg", translate: "0 0" }],
        { duration: ms, easing: "ease-in-out" });
        const shakes = Math.max(4, Math.round(ms / (beat / 2)));
        butt.current?.animate(Array.from({ length: shakes * 2 + 1 }, (_, i) => ({
          translate: i % 2 ? "0 -8px" : "0 0", rotate: i % 2 ? `${(i % 4 === 1 ? 1 : -1) * 16}deg` : "0deg",
          scale: i % 2 ? "1.08 0.92" : "1 1" })),
        { duration: ms, easing: "ease-in-out" });
      }
    };

    return () => {
      offState();
      offCursor();
      offBeat();
      cancelAnimationFrame(frame);
    };
  }, [api]);

  return (
    <div ref={el} className={`bb ${look}`} aria-hidden="true">
      <div ref={inner} className="bb-inner">
        <span className="wing left" />
        <span className="wing right" />
        <span ref={butt} className="bb-butt"><i /><i /></span>
        <div className="bb-body">
          <Eyes control={eyes} size="m" />
        </div>
        {wants && (
          <span className="bb-wants" title="Play some music">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 18V6l10-2v12" /><circle cx="6.5" cy="18" r="2.5" fill="currentColor" /><circle cx="16.5" cy="16" r="2.5" fill="currentColor" />
            </svg>
          </span>
        )}
        {carrying && (
          <span className="bb-file">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
              <path d="M7 3h7l4 4v14H7z" /><path d="M14 3v4h4" />
            </svg>
          </span>
        )}
      </div>
    </div>
  );
}
