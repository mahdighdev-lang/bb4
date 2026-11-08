// How the island looks: solid black, or glass (Mica-style: what's under the island, blurred and
// tinted), when it hides, and how BB says hello. Remembered on this PC.
import { useEffect, useState } from "react";
import { type AppBehind, bridge } from "./bridge";
import { type Rgb, gentle, mainColor } from "./tint";

export type LookName = "solid" | "glass";
/** wallpaper: the wallpaper under the island; app: the app in front, under the island;
 *  accent: Windows' accent colour over the wallpaper; none: the wallpaper, untinted. */
export type GlassTint = "wallpaper" | "app" | "accent" | "none";
/** When the island stays out of sight until the shortcut: over full-screen apps, also over
 *  maximized windows, or always. */
export type HideMode = "fullscreen" | "maximized" | "always";
/** BB's hello at start: peek (opens a little and says it out loud) or line (just a line of text
 *  on the pill, where lyrics go, while BB hops about happily). */
export type GreetStyle = "peek" | "line";

export interface Look {
  look: LookName;
  tint: GlassTint;
  hide: HideMode;
  greet: GreetStyle;
  companion: boolean; // BB leaves the notch: flies when you're away, dances, carries Tray files
  dances: boolean;    // ...and, while out, dances when music plays (off: it just flies about)
  errands: boolean;   // ...and flies off with Tray files (off: files come and go, BB stays put)
}

const KEY = "bb4-island-look";
let current: Look = { look: "solid", tint: "wallpaper", hide: "fullscreen", greet: "peek", companion: true, dances: true, errands: true };
try {
  const saved = JSON.parse(localStorage.getItem(KEY) ?? "null");
  if (saved && typeof saved === "object") {
    current = {
      look: ["solid", "glass"].includes(saved.look) ? saved.look : current.look,
      tint: ["wallpaper", "app", "accent", "none"].includes(saved.tint) ? saved.tint : current.tint,
      hide: ["fullscreen", "maximized", "always"].includes(saved.hide) ? saved.hide : current.hide,
      greet: ["peek", "line"].includes(saved.greet) ? saved.greet : current.greet,
      companion: typeof saved.companion === "boolean" ? saved.companion : current.companion,
      dances: typeof saved.dances === "boolean" ? saved.dances : current.dances,
      errands: typeof saved.errands === "boolean" ? saved.errands : current.errands,
    };
  }
} catch {
  /* defaults */
}
const listeners = new Set<(l: Look) => void>();

export function setLook(next: Partial<Look>): void {
  current = { ...current, ...next };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    /* not remembered, still applied */
  }
  listeners.forEach(l => l(current));
}

export function useLook(): Look {
  const [look, set] = useState(current);
  useEffect(() => {
    listeners.add(set);
    return () => void listeners.delete(set);
  }, []);
  return look;
}

function load(src: string): Promise<HTMLImageElement | null> {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/** The main colour of the top middle of the window-sized picture (where the island sits), or null. */
function colourOf(img: HTMLImageElement): Rgb | null {
  const canvas = document.createElement("canvas");
  canvas.width = 32;
  canvas.height = 16;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(img, img.width / 2 - 200, 0, 400, 120, 0, 0, 32, 16);
  return mainColor(ctx.getImageData(0, 0, 32, 16).data);
}

/** The picture blurred once, here, rather than on every frame while the island moves. Drawn a
 *  little larger so the blur's soft rim stays outside; this far blurred, the shift is invisible. */
function blurred(img: HTMLImageElement): string | null {
  const canvas = document.createElement("canvas");
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.filter = "blur(18px) saturate(1.45)";
  const grow = 1.2, ox = img.width * 0.5, oy = img.height * 0.3;
  ctx.drawImage(img, ox - ox * grow, oy - oy * grow, img.width * grow, img.height * grow);
  return canvas.toDataURL("image/jpeg", 0.85);
}

/** The wallpaper with the app in front laid over it where it covers the island's window. */
async function withApp(wallpaper: string | null, app: AppBehind | null): Promise<string | null> {
  if (!app) return wallpaper;
  const [wall, front] = await Promise.all([wallpaper ? load(wallpaper) : null, load(app.image)]);
  if (!front) return wallpaper;
  const canvas = document.createElement("canvas");
  canvas.width = wall?.width || 800;
  canvas.height = wall?.height || 420;
  const ctx = canvas.getContext("2d");
  if (!ctx) return wallpaper;
  if (wall) ctx.drawImage(wall, 0, 0);
  else {
    ctx.fillStyle = "#1a1a1e";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.drawImage(front, app.x, app.y, app.width, app.height);
  return canvas.toDataURL("image/jpeg", 0.9);
}

const fromHex = (hex: string): Rgb => ({
  r: parseInt(hex.slice(1, 3), 16), g: parseInt(hex.slice(3, 5), 16), b: parseInt(hex.slice(5, 7), 16),
});

export interface Glass {
  backdrop: string | null; // what's under the window (data URL)
  blurred: boolean;        // false: the plain picture, for a moment (the page blurs it meanwhile)
  tint: Rgb | null;
}

const APP_REFRESH_MS = 15_000; // the app's look changes as you use it

/** While glass: what's under the island (the wallpaper, re-read every 10 minutes for slideshows;
 *  with "app", the app in front over it, again when another app comes to the front and every
 *  15 s) and the tint: the colour there, Windows' accent colour, or none. */
export function useGlass(on: boolean, tint: GlassTint): Glass {
  const [glass, setGlass] = useState<Glass>({ backdrop: null, blurred: false, tint: null });
  useEffect(() => {
    if (!on) return;
    let live = true;
    let first = true;
    const read = async () => {
      const wallpaper = await bridge().wallpaper();
      const raw = tint === "app" ? await withApp(wallpaper, await bridge().appBehind()).catch(() => wallpaper) : wallpaper;
      if (!live) return;
      // the first time, show the picture at once (the page blurs it); later, swap only when ready
      if (first) setGlass(g => ({ ...g, backdrop: raw, blurred: false }));
      first = false;
      const img = raw ? await load(raw) : null;
      let backdrop = raw, done = false, colour: Rgb | null = null;
      try {
        const soft = img ? blurred(img) : null;
        if (soft) [backdrop, done] = [soft, true];
        if ((tint === "wallpaper" || tint === "app") && img) colour = colourOf(img);
      } catch {
        /* no canvas: the plain picture (blurred by the page), no tint */
      }
      if (tint === "accent") {
        const hex = await bridge().accentColor();
        colour = hex ? fromHex(hex) : null;
      }
      if (live) setGlass({ backdrop, blurred: done, tint: colour ? gentle(colour) : null });
    };
    void read();
    const t = setInterval(() => void read(), tint === "app" ? APP_REFRESH_MS : 10 * 60_000);
    const off = tint === "app" ? bridge().onFrontChanged(() => void read()) : () => {};
    return () => {
      live = false;
      clearInterval(t);
      off();
    };
  }, [on, tint]);
  return on ? glass : { backdrop: null, blurred: false, tint: null };
}
