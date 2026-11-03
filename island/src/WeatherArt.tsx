// Small animated weather pictures for the Home page: calm, slow movement only (rays turning,
// clouds drifting, drops falling, stars twinkling). Each part is a plain SVG shape animated by
// CSS (styles.css "Weather art"); reduced-motion turns the movement off.
import { useId } from "react";

export type WeatherIcon = "clear" | "partly" | "cloudy" | "fog" | "rain" | "snow" | "storm";

function Defs({ id }: { id: string }) {
  return (
    <defs>
      <radialGradient id={`${id}-sun`} cx="0.4" cy="0.35" r="0.7">
        <stop offset="0" stopColor="#fff3b0" />
        <stop offset="0.55" stopColor="#ffc94a" />
        <stop offset="1" stopColor="#ff9f2e" />
      </radialGradient>
      <radialGradient id={`${id}-moon`} cx="0.35" cy="0.3" r="0.8">
        <stop offset="0" stopColor="#fbfaf2" />
        <stop offset="1" stopColor="#c9cfe0" />
      </radialGradient>
      <linearGradient id={`${id}-cloud`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#ffffff" />
        <stop offset="1" stopColor="#c9d0dc" />
      </linearGradient>
      <linearGradient id={`${id}-cloud-dark`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#aeb6c4" />
        <stop offset="1" stopColor="#7c8597" />
      </linearGradient>
      <filter id={`${id}-glow`} x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation="2.2" />
      </filter>
    </defs>
  );
}

const cloudPath = "M18 46h28a10 10 0 0 0 1.4-19.9A14 14 0 0 0 20.6 24 11 11 0 0 0 18 46z";

function Sun({ id, x = 32, y = 32, r = 11 }: { id: string; x?: number; y?: number; r?: number }) {
  return (
    <g className="wx-sun" style={{ transformOrigin: `${x}px ${y}px` }}>
      <circle cx={x} cy={y} r={r + 3} fill="#ffc94a" opacity="0.45" filter={`url(#${id}-glow)`} />
      <g className="wx-rays" style={{ transformOrigin: `${x}px ${y}px` }}>
        {Array.from({ length: 8 }, (_, i) => (
          <line
            key={i}
            x1={x} y1={y - r - 4} x2={x} y2={y - r - 8}
            stroke="#ffc94a" strokeWidth="2.4" strokeLinecap="round"
            transform={`rotate(${i * 45} ${x} ${y})`}
          />
        ))}
      </g>
      <circle cx={x} cy={y} r={r} fill={`url(#${id}-sun)`} />
    </g>
  );
}

function Moon({ id, x = 32, y = 30, r = 12 }: { id: string; x?: number; y?: number; r?: number }) {
  // a crescent: the full disc with a slightly offset disc taken out of it
  return (
    <g className="wx-moon">
      <mask id={`${id}-crescent-${x}`}>
        <rect width="64" height="64" fill="#fff" />
        <circle cx={x + r * 0.5} cy={y - r * 0.38} r={r * 0.86} fill="#000" />
      </mask>
      <circle cx={x} cy={y} r={r + 2} fill="#dfe6ff" opacity="0.3" filter={`url(#${id}-glow)`} mask={`url(#${id}-crescent-${x})`} />
      <circle cx={x} cy={y} r={r} fill={`url(#${id}-moon)`} mask={`url(#${id}-crescent-${x})`} />
    </g>
  );
}

function Stars() {
  return (
    <g fill="#fff">
      <path className="wx-star" d="M50 14l1 2.4 2.4 1-2.4 1-1 2.4-1-2.4-2.4-1 2.4-1z" />
      <path className="wx-star late" d="M14 20l.7 1.6 1.6.7-1.6.7-.7 1.6-.7-1.6-1.6-.7 1.6-.7z" />
    </g>
  );
}

function Cloud({ id, dark = false, shift = 0, className = "" }: { id: string; dark?: boolean; shift?: number; className?: string }) {
  return (
    <g className={`wx-cloud ${className}`}>
      <path d={cloudPath} transform={`translate(${shift} 0)`} fill={`url(#${id}-${dark ? "cloud-dark" : "cloud"})`} />
    </g>
  );
}

export function WeatherArt({ icon, day, size = 48 }: { icon: WeatherIcon; day: boolean; size?: number }) {
  const id = useId().replace(/:/g, "");
  const body = (() => {
    switch (icon) {
      case "clear":
        return day ? <Sun id={id} /> : <><Stars /><Moon id={id} /></>;
      case "partly":
        return (
          <>
            {day ? <Sun id={id} x={24} y={24} r={9} /> : <><Stars /><Moon id={id} x={24} y={22} r={10} /></>}
            <Cloud id={id} shift={4} className="drift" />
          </>
        );
      case "cloudy":
        return (
          <>
            <g transform="translate(-8 -10) scale(0.8)"><Cloud id={id} dark className="drift slow" /></g>
            <Cloud id={id} shift={2} className="drift" />
          </>
        );
      case "rain":
        return (
          <>
            <Cloud id={id} dark />
            <g stroke="#9fd0ff" strokeWidth="2.6" strokeLinecap="round">
              <line className="wx-drop" x1="24" y1="49" x2="21.5" y2="57" />
              <line className="wx-drop d2" x1="33" y1="49" x2="30.5" y2="57" />
              <line className="wx-drop d3" x1="42" y1="49" x2="39.5" y2="57" />
            </g>
          </>
        );
      case "snow":
        return (
          <>
            <Cloud id={id} />
            <g fill="#ffffff">
              <circle className="wx-flake" cx="24" cy="52" r="1.8" />
              <circle className="wx-flake d2" cx="33" cy="52" r="1.8" />
              <circle className="wx-flake d3" cx="42" cy="52" r="1.8" />
            </g>
          </>
        );
      case "storm":
        return (
          <>
            <Cloud id={id} dark />
            <path className="wx-bolt" d="M34 44l-6 10h5l-3 8 9-12h-5l3-6z" fill="#ffd54a" />
          </>
        );
      case "fog":
        return (
          <g stroke="#cfd6e2" strokeWidth="3" strokeLinecap="round" opacity="0.9">
            <line className="wx-mist" x1="14" y1="26" x2="46" y2="26" />
            <line className="wx-mist d2" x1="18" y1="34" x2="50" y2="34" />
            <line className="wx-mist d3" x1="12" y1="42" x2="42" y2="42" />
          </g>
        );
    }
  })();
  return (
    <svg className="wx" viewBox="0 0 64 64" width={size} height={size} role="img" aria-label={`${icon}, ${day ? "day" : "night"}`}>
      <Defs id={id} />
      {body}
    </svg>
  );
}

/**
 * The larger scene for the middle of the clock card: the same sky, with more room to move.
 * Clouds drift across, a field of stars twinkles at night, rain and snow fall in staggered
 * streaks. Only transforms and opacity animate (smooth on the GPU), on long eased loops.
 */
export function WeatherScene({ icon, day }: { icon: WeatherIcon; day: boolean }) {
  const id = useId().replace(/:/g, "");
  const cloudy = icon !== "clear" && icon !== "fog";
  const dark = icon === "rain" || icon === "storm";
  const showBody = icon === "clear" || icon === "partly";
  const stars = !day && (icon === "clear" || icon === "partly");
  const drops = icon === "rain" || icon === "storm" ? 12 : 0;
  const flakes = icon === "snow" ? 12 : 0;
  const falling = drops > 0 || flakes > 0 || icon === "storm"; // the cloud sits higher, smaller
  return (
    <svg className={`wx-scene${icon === "storm" ? " storm" : ""}`} viewBox="0 0 200 96" preserveAspectRatio="xMidYMid meet"
      role="img" aria-label={`${icon}, ${day ? "day" : "night"}`}>
      <Defs id={id} />
      {stars && (
        <g fill="#fff">
          {[[22, 14, 0], [48, 30, 1.1], [150, 12, 0.5], [176, 34, 1.8], [126, 26, 2.4], [92, 10, 1.4]].map(([x, y, d]) => (
            <circle key={`${x}`} className="sc-star" cx={x} cy={y} r={1.1} style={{ animationDelay: `${d}s` }} />
          ))}
        </g>
      )}
      {showBody && (
        <g transform={icon === "partly" ? "translate(66 4)" : "translate(68 6)"}>
          {day ? <Sun id={id} x={32} y={34} r={icon === "partly" ? 15 : 18} /> : <Moon id={id} x={32} y={34} r={icon === "partly" ? 15 : 18} />}
        </g>
      )}
      {cloudy && (
        <>
          <g className="sc-cloud far"><g transform="translate(10 4) scale(1.3)"><path d={cloudPath} fill={`url(#${id}-cloud-dark)`} opacity="0.55" /></g></g>
          <g className="sc-cloud near"><g transform={icon === "partly" ? "translate(70 22) scale(1.5)" : falling ? "translate(60 -6) scale(1.5)" : "translate(52 10) scale(1.8)"}>
            <path d={cloudPath} fill={`url(#${id}-${dark ? "cloud-dark" : "cloud"})`} />
          </g></g>
          {icon === "cloudy" && (
            <g className="sc-cloud far slow"><g transform="translate(118 18) scale(1.2)"><path d={cloudPath} fill={`url(#${id}-cloud)`} opacity="0.85" /></g></g>
          )}
        </>
      )}
      {drops > 0 && (
        <g stroke="#9fd0ff" strokeWidth="2.2" strokeLinecap="round" opacity="0.9">
          {Array.from({ length: drops }, (_, i) => (
            <line key={i} className="sc-drop" x1={90 + (i % 6) * 10} y1={70} x2={87 + (i % 6) * 10} y2={79}
              style={{ animationDelay: `${-(i * 0.17) % 1.1}s`, translate: `${i >= 6 ? 6 : 0}px 0` }} />
          ))}
        </g>
      )}
      {flakes > 0 && (
        <g fill="#fff">
          {Array.from({ length: flakes }, (_, i) => (
            <circle key={i} className="sc-flake" cx={88 + (i % 6) * 10 + (i >= 6 ? 5 : 0)} cy={70} r={2}
              style={{ animationDelay: `${-(i * 0.43) % 3.2}s` }} />
          ))}
        </g>
      )}
      {icon === "storm" && <path className="sc-bolt" d="M118 66l-8 13h6l-3 11 12-15h-6l3-9z" fill="#ffd54a" />}
      {icon === "fog" && (
        <g stroke="#d6dce6" strokeWidth="5" strokeLinecap="round">
          <line className="sc-mist" x1="40" y1="30" x2="160" y2="30" />
          <line className="sc-mist b" x1="56" y1="46" x2="176" y2="46" />
          <line className="sc-mist c" x1="30" y1="62" x2="140" y2="62" />
        </g>
      )}
    </svg>
  );
}

/** A faint glow for the clock card that matches the sky. */
export function skyGlow(icon: WeatherIcon, day: boolean): string {
  if (!day) return "rgb(70 96 190 / 0.32)";
  return { clear: "rgb(255 190 70 / 0.3)", partly: "rgb(255 200 110 / 0.22)", rain: "rgb(90 150 230 / 0.26)",
    storm: "rgb(120 110 200 / 0.28)", snow: "rgb(200 220 255 / 0.24)", fog: "rgb(180 190 205 / 0.2)",
    cloudy: "rgb(160 175 200 / 0.2)" }[icon];
}
