// The eyes' slow drift through every colour (a full turn a minute), as the page's --hue.
// It used to be a CSS animation on the whole page, which made Chromium restyle everything on
// every frame (144 times a second on this PC) for a change nobody can see frame to frame. Here it
// steps 4 times a second, and the eyes' own colour transition (styles.css) smooths the steps.
export const START = 18;      // where the drift starts, as before
export const TURN_MS = 60_000;
export const STEP_MS = 250;

export function hueAt(ms: number): number {
  return Math.round((START + ((ms % TURN_MS) / TURN_MS) * 360) * 10) / 10;
}

export function startHueDrift(root: HTMLElement = document.documentElement): () => void {
  const set = () => root.style.setProperty("--hue", String(hueAt(Date.now())));
  set();
  const t = setInterval(set, STEP_MS);
  return () => clearInterval(t);
}
