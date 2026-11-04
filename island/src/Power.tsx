// Power, from the island's header: a sheet that slides down under the header with Sleep,
// Hibernate (Windows only), Restart and Shut down (each needs a second tap), and slides back up when it closes.
import { type ReactNode, useEffect, useState } from "react";
import type { PowerAction } from "./bridge";
import { platform } from "./bridge";
import { POWER_LABELS } from "./greetings";
import { platformText, powerActions } from "./platform";

const icon = (d: ReactNode, size: number) => (
  <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    {d}
  </svg>
);

export const POWER_ICONS: Record<PowerAction, ReactNode> = {
  sleep: <path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z" />,
  hibernate: <><path d="M12 3v3M12 18v3M4.2 7.5l2.6 1.5M17.2 15l2.6 1.5M4.2 16.5 6.8 15M17.2 9l2.6-1.5" /><circle cx="12" cy="12" r="2.5" /></>,
  restart: <path d="M4 12a8 8 0 1 0 2.3-5.6M4 4v4h4" />,
  shutdown: <><path d="M12 3v8" /><path d="M6.3 7.3a8 8 0 1 0 11.4 0" /></>,
};

export const LEAVE_MS = 200;

/** Keeps something on screen for its leaving animation: `shown` while it should be there or is
 *  still leaving, `leaving` during the last `ms`. */
export function useLeaving(open: boolean, ms = LEAVE_MS): { shown: boolean; leaving: boolean } {
  const [shown, setShown] = useState(open);
  useEffect(() => {
    if (open) {
      setShown(true);
      return;
    }
    const t = setTimeout(() => setShown(false), ms);
    return () => clearTimeout(t);
  }, [open, ms]);
  return { shown: open || shown, leaving: !open && shown };
}

/** The ⏻ button in the header. */
export function PowerButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <button
      className="close power-button"
      aria-label="Power options"
      aria-expanded={open}
      title={platformText(platform()).powerTitle}
      onClick={onToggle}
    >
      {icon(POWER_ICONS.shutdown, 16)}
    </button>
  );
}

/** The sheet itself; a tap outside it (on the dimmed page) closes it. */
export function PowerSheet({ open, onPower, onClose }: {
  open: boolean;
  onPower: (a: PowerAction) => void;
  onClose: () => void;
}) {
  const { shown, leaving } = useLeaving(open);
  const [armed, setArmed] = useState<PowerAction | null>(null);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(null), 3000);
    return () => clearTimeout(t);
  }, [armed]);
  useEffect(() => {
    if (!open) setArmed(null);
  }, [open]);
  if (!shown) return null;
  return (
    <div className={`power-layer${leaving ? " leaving" : ""}`}>
      <div className="power-dim" onClick={onClose} aria-hidden="true" />
      <div className="power-menu" role="group" aria-label="Power">
        {powerActions(platform()).map(a => (
          <button
            key={a}
            className={`power-choice${armed === a ? " armed" : ""}`}
            disabled={leaving}
            onClick={() => (armed === a ? onPower(a) : setArmed(a))}
          >
            {icon(POWER_ICONS[a], 18)}
            <span>{armed === a ? "Tap again" : POWER_LABELS[a]}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
