// A damped spring: what makes the island's changes of shape feel physical. Unlike a fixed-length
// CSS transition, a spring keeps its speed when the target changes halfway (hover, then click),
// so the island never jerks.

export interface SpringConfig {
  stiffness: number;
  damping: number;
  mass: number;
}

/** Quick, with a slight overshoot (damping ratio about 0.78). */
export const MORPH: SpringConfig = { stiffness: 420, damping: 32, mass: 1 };

export interface SpringState {
  value: number;
  velocity: number;
}

const MAX_STEP = 1 / 240; // seconds; small steps keep a stiff spring stable
const MAX_FRAME = 0.064;  // after a hidden window or a slow frame, don't jump far ahead

/** Advances the spring by `dt` seconds towards `target`. */
export function step(state: SpringState, target: number, dt: number, config: SpringConfig = MORPH): SpringState {
  let { value, velocity } = state;
  let left = Math.min(Math.max(dt, 0), MAX_FRAME);
  while (left > 0) {
    const h = Math.min(MAX_STEP, left);
    const force = -config.stiffness * (value - target) - config.damping * velocity;
    velocity += (force / config.mass) * h;
    value += velocity * h;
    left -= h;
  }
  return { value, velocity };
}

/** Close enough to stop animating (`precision` in the value's own unit, e.g. pixels). */
export function settled(state: SpringState, target: number, precision = 0.1): boolean {
  return Math.abs(state.value - target) < precision && Math.abs(state.velocity) < precision * 10;
}
