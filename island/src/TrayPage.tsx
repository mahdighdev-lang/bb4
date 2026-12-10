// The Tray tab: your phone and this PC over your own Wi-Fi. Turn Phone on, scan the code with the
// phone's camera, and its browser opens a small BB4 page to send and get files (no app needed).
// Windows' Quick Share is a second way for Android phones (AirDrop on a Mac, for iPhones).
import type { ReactNode } from "react";
import { bridge, platform } from "./bridge";
import { platformText } from "./platform";
import { type TrayControl, fileSize, stopsIn } from "./tray";

const line = { fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" } as const;
const icon = (d: ReactNode, size = 16) => <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" {...line}>{d}</svg>;
const PHONE = <><rect x="7" y="2.5" width="10" height="19" rx="2.5" /><path d="M11 18.5h2" /></>;

const when = (ms: number | undefined) =>
  ms ? new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";

export function TrayPage({ tray }: { tray: TrayControl }) {
  const s = tray.state;
  const phone = s?.phone;
  return (
    <div className="tray">
      <section className="tray-phone" aria-label="Phone">
        {phone?.on && phone.qr ? (
          <>
            <img className="qr" alt={`QR code for ${phone.url}`} src={phone.qr} />
            <div className="small">Scan with your phone's camera</div>
            <div className="muted small tray-address" title={phone.url ?? ""}>{phone.address} · same Wi-Fi</div>
            <div className="tray-phone-end">
              <span className="muted small" role="timer">{phone.busy ? "Receiving…" : `Stops in ${stopsIn(phone.stops_in)} if unused`}</span>
              <button className="link small" onClick={() => void tray.phoneOff()}>Stop</button>
            </div>
          </>
        ) : (
          <>
            <span className="tray-phone-icon">{icon(PHONE, 34)}</span>
            <button className="tray-connect" onClick={() => void tray.phoneOn()} disabled={tray.starting || !tray.reachable}>
              {tray.starting ? "Starting…" : "Connect your phone"}
            </button>
            <p className="muted small">
              {!tray.reachable ? "BB4 isn't answering." : phone?.error ?? platformText(platform()).phoneHelp}
            </p>
            <button className="link small" onClick={() => void bridge().quickShare()} title={platformText(platform()).shareTitle}>
              {platformText(platform()).shareLabel}
            </button>
          </>
        )}
      </section>

      <section className="tray-lists">
        <div className="tray-list">
          <div className="tray-head">
            <h2>From your phone</h2>
            {s && <button className="link small" onClick={() => void bridge().trayOpen("", true)}>Open folder</button>}
          </div>
          {s?.received.length ? (
            <ul aria-label="From your phone">
              {s.received.slice(0, 6).map(f => (
                <li key={`${f.name}${f.at}`}>
                  <button className="tray-file" onClick={() => void bridge().trayOpen(f.name, false)} aria-label={`Show ${f.name} in its folder`} title="Show it in its folder">
                    <span className="ellipsis">{f.name}</span>
                    <span className="muted small nowrap">{fileSize(f.size)} · {when(f.at)}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="muted small">Nothing yet. Files you send land in Downloads\BB4.</p>}
        </div>
        <div className="tray-list">
          <div className="tray-head">
            <h2>To your phone</h2>
            <button className="link small" onClick={() => void tray.addFiles()} disabled={!s}>Add files…</button>
          </div>
          {s?.offered.length ? (
            <ul aria-label="To your phone">
              {s.offered.map(f => (
                <li key={f.id}>
                  <span className="tray-file">
                    <span className="ellipsis">{f.name}</span>
                    <span className="muted small nowrap">{fileSize(f.size)}</span>
                  </span>
                  <button className="tray-remove" aria-label={`Stop offering ${f.name}`} onClick={() => void tray.withdraw(f.id!)}>
                    {icon(<path d="M6 6l12 12M18 6 6 18" />, 12)}
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="muted small">Add files here, then save them from your phone's BB4 page.</p>}
        </div>
      </section>
    </div>
  );
}

/** On the pill while Phone is on: a small phone, so you know BB4 is listening on your Wi-Fi. */
export function PillPhone() {
  return <span className="pill-phone" title="Phone is connected (Tray)" aria-label="Phone tray is on">{icon(PHONE, 14)}</span>;
}
