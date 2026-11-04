// How BB flies: towards a target with a soft spring (it speeds up, glides and settles instead of
// moving at one speed), tilting into the turn, and out of the way of your pointer. Pure maths,
// stepped once a frame by Companion.tsx.

export interface Vec {
  x: number;
  y: number;
}

export interface Body {
  pos: Vec;
  vel: Vec;
}

export interface Area {
  width: number;
  height: number;
}

export const SIZE = 64;          // BB's body, px
export const MARGIN = 40;        // never closer to the screen's edge than this while wandering
export const KEEP_AWAY = 150;    // px: the pointer pushes BB aside within this
export const NOTCH_ZONE = 120;   // px from the top: the island's own space, BB doesn't hover there

const dist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y);

/** One frame (`dt` seconds) towards `target`. `speed` caps how fast BB flies (px/s); `stiffness`
 *  is how eagerly it goes. Damped just enough not to overshoot much. */
export function step(body: Body, target: Vec, dt: number, speed = 220, stiffness = 6): Body {
  const k = stiffness, c = 2 * Math.sqrt(k) * 0.9;
  let vx = body.vel.x + ((target.x - body.pos.x) * k - body.vel.x * c) * dt;
  let vy = body.vel.y + ((target.y - body.pos.y) * k - body.vel.y * c) * dt;
  const v = Math.hypot(vx, vy);
  if (v > speed) {
    vx = (vx / v) * speed;
    vy = (vy / v) * speed;
  }
  return { pos: { x: body.pos.x + vx * dt, y: body.pos.y + vy * dt }, vel: { x: vx, y: vy } };
}

/** Arrived: close and nearly still. */
export const arrived = (body: Body, target: Vec, near = 3) =>
  dist(body.pos, target) < near && Math.hypot(body.vel.x, body.vel.y) < 25;

/** Leaning into the flight, in degrees (a little, never upside down). */
export const tilt = (vel: Vec) => Math.max(-18, Math.min(18, vel.x * 0.06));

/** Somewhere to fly to next: inside the screen, below the notch, not too near the pointer, and
 *  a fair way from where BB is now. */
export function nextWaypoint(area: Area, from: Vec, pointer: Vec | null, random: () => number = Math.random): Vec {
  let best: Vec | null = null;
  for (let tries = 0; tries < 12; tries++) {
    const p = {
      x: MARGIN + SIZE / 2 + random() * Math.max(1, area.width - 2 * MARGIN - SIZE),
      y: NOTCH_ZONE + random() * Math.max(1, area.height - NOTCH_ZONE - MARGIN - SIZE),
    };
    if (pointer && dist(p, pointer) < KEEP_AWAY * 1.5) continue;
    if (dist(p, from) < Math.min(area.width, area.height) * 0.2) continue;
    best = p;
    break;
  }
  return best ?? { x: area.width / 2, y: area.height / 2 };
}

/** If the pointer comes close, where BB should be instead: moved straight away from it, and kept
 *  on the screen. Otherwise `target` as it was. */
export function avoid(target: Vec, pos: Vec, pointer: Vec | null, area: Area): Vec {
  if (!pointer) return target;
  const d = dist(pos, pointer);
  if (d >= KEEP_AWAY) return target;
  const ux = d > 0.5 ? (pos.x - pointer.x) / d : 1, uy = d > 0.5 ? (pos.y - pointer.y) / d : 0;
  const push = KEEP_AWAY - d + 40;
  return clamp({ x: pos.x + ux * push, y: pos.y + uy * push }, area);
}

export function clamp(p: Vec, area: Area): Vec {
  const half = SIZE / 2;
  return {
    x: Math.max(half, Math.min(area.width - half, p.x)),
    y: Math.max(half, Math.min(area.height - half, p.y)),
  };
}

/** The nearest point just off the screen's side edge, for errands (BB flies off with a file). */
export function offscreen(pos: Vec, area: Area): Vec {
  return pos.x < area.width / 2 ? { x: -SIZE * 1.5, y: pos.y } : { x: area.width + SIZE * 1.5, y: pos.y };
}

/** Where BB sleeps: down in the bottom-right corner, out of the way. */
export const bed = (area: Area): Vec => ({ x: area.width - MARGIN - SIZE, y: area.height - MARGIN - SIZE / 2 });
