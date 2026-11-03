// How the island looks: solid black, or glass (Windows' blur behind it, tinted). Remembered on this PC.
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

/** The look, and whether glass really shows (false where Windows can't do it). */
export function useLook(): Look & { glass: boolean } {
  const [look, set] = useState(current);
  const [glass, setGlass] = useState(false);
  useEffect(() => {
    listeners.add(set);
    return () => void listeners.delete(set);
  }, []);
  useEffect(() => {
    let live = true;
    void bridge().setLook(look.look).then(shown => live && setGlass(look.look === "glass" && shown));
    return () => {
      live = false;
    };
  }, [look.look]);
  return { ...look, glass };
}

/** Reads a small image (data URL) and returns its main colour. */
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
        ctx.drawImage(img, 0, 0, 32, 16);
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

/** The glass's tint: from the wallpaper behind the island (checked every 10 minutes, for
 *  slideshows), from Windows' accent colour, or none. */
export function useGlassTint(on: boolean, tint: GlassTint): Rgb | null {
  const [colour, setColour] = useState<Rgb | null>(null);
  useEffect(() => {
    setColour(null);
    if (!on || tint === "none") return;
    let live = true;
    const read = async () => {
      let found: Rgb | null = null;
      if (tint === "accent") {
        const hex = await bridge().accentColor();
        found = hex ? fromHex(hex) : null;
      } else {
        const strip = await bridge().wallpaper();
        found = strip ? await colourOf(strip) : null;
      }
      if (live) setColour(found ? gentle(found) : null);
    };
    void read();
    const t = setInterval(() => void read(), 10 * 60_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [on, tint]);
  return colour;
}
