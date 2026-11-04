// Listens to what the PC plays and keeps the equalizer's meter up to date (see levels.ts).
// Electron hands over the system's "loopback" audio (main.cjs); in a plain browser or in tests
// there is none, and the island shows the clock instead.
import { type RefObject, useEffect, useRef, useState } from "react";
import { type Meter, bandLevels, isPlaying, newMeter, stepMeter } from "./levels";

export interface AudioLevels {
  meter: RefObject<Meter>;
  playing: boolean; // something is audible right now (silence for over a second = false)
}

/** `active`: false while the island is hidden, which pauses the analysis to save CPU. */
/** `run`: a new number starts listening afresh (after the PC wakes, its sound devices may differ). */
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

  // Measure every frame while the island is on screen.
  useEffect(() => {
    if (!active) return;
    let frame = 0;
    let last = performance.now();
    let spectrum: Float32Array<ArrayBuffer> | null = null;
    const levels = new Float32Array(6);
    let wasPlaying = isPlaying(meter.current);
    const tick = (now: number) => {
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
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [active]);

  return { meter, playing };
}
