// Colours for the gradients: the main colour of an album cover (or of the wallpaper, for the
// glass look). Plain functions over pixels, plus a hook that reads a cover through a canvas.
import { useEffect, useState } from "react";

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

/**
 * The colour that stands out in RGBA pixels: an average weighted towards saturated, mid-bright
 * pixels, so a mostly black cover with a red logo gives red, not grey. null for an all-grey image.
 */
export function mainColor(pixels: Uint8ClampedArray | number[]): Rgb | null {
  let r = 0, g = 0, b = 0, total = 0, colourful = 0;
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    const pr = pixels[i], pg = pixels[i + 1], pb = pixels[i + 2], alpha = pixels[i + 3] / 255;
    const max = Math.max(pr, pg, pb), min = Math.min(pr, pg, pb);
    const saturation = max === 0 ? 0 : (max - min) / max;
    const light = (max + min) / 510;
    const weight = alpha * (0.05 + saturation * saturation) * (1 - Math.abs(light - 0.5) * 1.4);
    if (weight <= 0) continue;
    r += pr * weight; g += pg * weight; b += pb * weight; total += weight;
    colourful += saturation * weight;
  }
  if (total < 1e-6 || colourful / total < 0.15) return null; // black, white and grey: no tint
  return { r: Math.round(r / total), g: Math.round(g / total), b: Math.round(b / total) };
}

/** Keeps a colour readable behind white text: not too bright, not too dull. */
export function gentle({ r, g, b }: Rgb): Rgb {
  const max = Math.max(r, g, b);
  const scale = max > 190 ? 190 / max : max < 70 && max > 0 ? 70 / max : 1;
  return { r: Math.round(r * scale), g: Math.round(g * scale), b: Math.round(b * scale) };
}

export const css = ({ r, g, b }: Rgb) => `rgb(${r} ${g} ${b})`;

/** The cover's main colour, read through a small canvas (null until known, or for grey covers). */
export function useCoverColor(src: string | null): Rgb | null {
  const [color, setColor] = useState<Rgb | null>(null);
  useEffect(() => {
    setColor(null);
    if (!src || typeof document === "undefined") return;
    let live = true;
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 24;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, 24, 24);
        const found = mainColor(ctx.getImageData(0, 0, 24, 24).data);
        if (live) setColor(found ? gentle(found) : null);
      } catch {
        /* no canvas (tests): keep the eyes' colour */
      }
    };
    img.src = src;
    return () => {
      live = false;
    };
  }, [src]);
  return color;
}
