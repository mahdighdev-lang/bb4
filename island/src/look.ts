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

/** The main colour of the top middle of an image (where the island sits), or null. */
function colourOf(src: string): Promise<Rgb | null> {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 32;
        canvas.height = 16;
        const ctx = canvas.getContext("2d");
        if (!ctx) return resolve(null);
        // the island's middle 400 px and top 120 px of the window-sized picture
        ctx.drawImage(img, img.width / 2 - 200, 0, 400, 120, 0, 0, 32, 16);
        resolve(mainColor(ctx.getImageData(0, 0, 32, 16).data));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

const fromHex = (hex: string): Rgb => ({
  r: parseInt(hex.slice(1, 3), 16), g: parseInt(hex.slice(3, 5), 16), b: parseInt(hex.slice(5, 7), 16),
});

export interface Glass {
  backdrop: string | null; // the wallpaper under the window (data URL)
  tint: Rgb | null;
}

/** While glass: the wallpaper under the island (re-read every 10 minutes, for slideshows) and
 *  the tint: the wallpaper's colour there, Windows' accent colour, or none. */
export function useGlass(on: boolean, tint: GlassTint): Glass {
  const [glass, setGlass] = useState<Glass>({ backdrop: null, tint: null });
  useEffect(() => {
    if (!on) return;
    let live = true;
    const read = async () => {
      const backdrop = await bridge().wallpaper();
      if (!live) return;
      setGlass(g => ({ ...g, backdrop })); // show the wallpaper at once; the tint follows
      let colour: Rgb | null = null;
      if (tint === "accent") {
        const hex = await bridge().accentColor();
        colour = hex ? fromHex(hex) : null;
      } else if (tint === "wallpaper" && backdrop) {
        colour = await colourOf(backdrop);
      }
      if (live) setGlass({ backdrop, tint: colour ? gentle(colour) : null });
    };
    void read();
    const t = setInterval(() => void read(), 10 * 60_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [on, tint]);
  return on ? glass : { backdrop: null, tint: null };
}
