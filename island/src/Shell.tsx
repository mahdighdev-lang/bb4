// What you see of the island: one SVG shape covering the body and the two inward curves where it
// meets the top edge. Drawn as SVG because SVG shapes always get smooth (anti-aliased) edges, and
// as one shape so there is no join between the curves and the body. morph.ts sets its outline and
// size on every frame (the [data-notch] paths, the [data-backdrop] image).
import { useId } from "react";
import { WINDOW } from "./morph";

export function Shell({ glass, backdrop, blurred }: { glass: boolean; backdrop: string | null; blurred: boolean }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg className="shell" aria-hidden="true" width="0" height="0">
      <defs>
        {/* solid: near-black, deepening downwards, a hint of the tint low down */}
        <linearGradient id={`${id}-fill`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#0d0d0f" />
          <stop offset="0.3" stopColor="#0d0d0f" />
          <stop offset="0.6" stopColor="#0b0b0c" />
          <stop offset="1" stopColor="#050506" />
        </linearGradient>
        <radialGradient id={`${id}-glow`} cx="0.5" cy="1.2" r="0.9">
          <stop offset="0" style={{ stopColor: "var(--tint)", stopOpacity: 0.16 }} />
          <stop offset="0.75" style={{ stopColor: "var(--tint)", stopOpacity: 0 }} />
        </radialGradient>
        {/* glass: darkens the blurred wallpaper enough for white text, leaning to the tint */}
        <linearGradient id={`${id}-veil`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: "color-mix(in srgb, var(--glass, #26262b) 28%, rgb(16 16 20 / 0.42))" }} />
          <stop offset="0.6" style={{ stopColor: "rgb(8 8 10 / 0.6)" }} />
          <stop offset="1" style={{ stopColor: "rgb(8 8 10 / 0.6)" }} />
        </linearGradient>
        <mask id={`${id}-shape`}>
          <path data-notch fill="#fff" />
        </mask>
      </defs>
      {glass ? (
        <g mask={`url(#${id}-shape)`}>
          <rect width="100%" height="100%" fill="#1a1a1e" />
          {backdrop && (
            <image
              data-backdrop
              href={backdrop}
              width={WINDOW.width}
              height={WINDOW.height}
              preserveAspectRatio="none"
              style={blurred ? undefined : { filter: "blur(18px)" }}
            />
          )}
          <rect width="100%" height="100%" fill={`url(#${id}-veil)`} />
        </g>
      ) : (
        <>
          <path data-notch fill={`url(#${id}-fill)`} />
          <path data-notch fill={`url(#${id}-glow)`} />
        </>
      )}
    </svg>
  );
}
