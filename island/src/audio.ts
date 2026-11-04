// Listens to what the PC plays and keeps the equalizer's meter up to date (see levels.ts).
// Electron hands over the system's "loopback" audio (main.cjs); in a plain browser or in tests
// there is none, and the island shows the clock instead.
import { type RefObject, useEffect, useRef, useState } from "react";
import { type Meter, bandLevels, isPlaying, newMeter, stepMeter } from "./levels";

export interface AudioLevels {
  meter: RefObject<Meter>;
  playing: boolean; // something is audible right now (silence for over a second = false)
}

/** How often the sound is checked while it is silent. */
export const SILENT_MS = 100;

/** `active`: false while the island is hidden, which pauses the analysis to save CPU. `run`: a new
 *  number starts listening afresh (after the PC wakes, its sound devices may differ). */
export function useAudioLevels(active: boolean, run = 0): AudioLevels {
  const meter = useRef<Meter>(newMeter());
  const [playing, setPlaying] = useState(false);
  const analyser = useRef<AnalyserNode | null>(null);

  // Start listening once; stop when the island goes away.
  useEffect(() => {
    const media = navigator.mediaDevices;
    if (typeof media?.getDisplayMedia !== "function" || typeof AudioContext === "undefined") return;
    let stream: MediaStream | undefined;
    let context: AudioContext | undefined;
    let cancelled = false;
    media
      .getDisplayMedia({ audio: true, video: true })
      .then(s => {
        stream = s;
        s.getVideoTracks().forEach(t => t.stop()); // only the sound is wanted
        if (cancelled || s.getAudioTracks().length === 0) return;
        context = new AudioContext();
        const node = context.createAnalyser();
        node.fftSize = 2048;
        node.smoothingTimeConstant = 0.5;
        context.createMediaStreamSource(s).connect(node); // measured only: not played back
        analyser.current = node;
      })
      .catch(() => {
        /* no loopback audio on this PC: the clock stays */
      });
    return () => {
      cancelled = true;
      analyser.current = null;
      stream?.getTracks().forEach(t => t.stop());
      void context?.close();
    };
  }, [run]);

  // Measure while the island is on screen: every frame (at most 60 a second) while something
  // plays, so the bars move smoothly, and 10 times a second in silence, just to notice when sound
  // starts. Measuring every frame all the time kept the page busy 144 times a second for nothing.
  useEffect(() => {
    if (!active) return;
    let frame = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let last = performance.now();
    let spectrum: Float32Array<ArrayBuffer> | null = null;
    const levels = new Float32Array(6);
    let wasPlaying = isPlaying(meter.current);
    const tick = () => {
      const now = performance.now();
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const node = analyser.current;
      if (node) {
        if (!spectrum || spectrum.length !== node.frequencyBinCount) spectrum = new Float32Array(node.frequencyBinCount);
        node.getFloatFrequencyData(spectrum);
        bandLevels(spectrum, node.context.sampleRate, levels);
        stepMeter(meter.current, levels, dt);
        const playingNow = isPlaying(meter.current);
        if (playingNow !== wasPlaying) {
          wasPlaying = playingNow;
          setPlaying(playingNow);
        }
      }
      schedule();
    };
    const schedule = () => {
      if (wasPlaying) {
        // the next frame, but no more than 60 a second (this screen draws 144)
        frame = requestAnimationFrame(t => {
          if (t - last < 1000 / 61) schedule();
          else tick();
        });
      } else {
        timer = setTimeout(tick, SILENT_MS);
      }
    };
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [active]);

  return { meter, playing };
}
