// How the island looks: solid black, or glass (Mica-style: your wallpaper under the island,
// blurred and tinted). Remembered on this PC.
import { useEffect, useState } from "react";
import { bridge } from "./bridge";
import { type Rgb, gentle, mainColor } from "./tint";

export type LookName = "solid" | "glass";
export type GlassTint = "wallpaper" | "accent" | "none";

export interface Look {
  look: LookName;
  tint: GlassTint;
}

const KEY = "bb4-island-look";
let current: Look = { look: "solid", tint: "wallpaper" };
try {
  const saved = JSON.parse(localStorage.getItem(KEY) ?? "null");
  if (saved && ["solid", "glass"].includes(saved.look) && ["wallpaper", "accent", "none"].includes(saved.tint)) {
    current = saved;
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

const fromHex = (hex: string): Rgb => ({
  r: parseInt(hex.slice(1, 3), 16), g: parseInt(hex.slice(3, 5), 16), b: parseInt(hex.slice(5, 7), 16),
});

export interface Glass {
  backdrop: string | null; // the wallpaper under the window (data URL)
  blurred: boolean;        // false: the plain picture, for a moment (the page blurs it meanwhile)
  tint: Rgb | null;
}

/** While glass: the wallpaper under the island (re-read every 10 minutes, for slideshows) and
 *  the tint: the wallpaper's colour there, Windows' accent colour, or none. */
export function useGlass(on: boolean, tint: GlassTint): Glass {
  const [glass, setGlass] = useState<Glass>({ backdrop: null, blurred: false, tint: null });
  useEffect(() => {
    if (!on) return;
    let live = true;
    const read = async () => {
      const raw = await bridge().wallpaper();
      if (!live) return;
      setGlass(g => ({ ...g, backdrop: raw, blurred: false })); // at once; blur and tint follow
      const img = raw ? await load(raw) : null;
      let backdrop = raw, done = false, colour: Rgb | null = null;
      try {
        const soft = img ? blurred(img) : null;
        if (soft) [backdrop, done] = [soft, true];
        if (tint === "wallpaper" && img) colour = colourOf(img);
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
    const t = setInterval(() => void read(), 10 * 60_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [on, tint]);
  return on ? glass : { backdrop: null, blurred: false, tint: null };
}
