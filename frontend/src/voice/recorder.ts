/** Microphone capture. Audio stays in memory and goes only to the local BB4
 *  backend (never to a browser speech service, which may send it elsewhere). */

export type SilenceVerdict = "idle" | "speech" | "done" | "gave-up";

export interface SilenceOptions {
  /** RMS level (0..1) that counts as speech. */
  threshold?: number;
  /** Quiet this long after speech ends the recording. */
  silenceMs?: number;
  /** Ignore blips shorter than this. */
  minSpeechMs?: number;
  /** Give up if nobody speaks within this time. */
  noSpeechMs?: number;
}

/** Pure end-of-speech detector, kept separate so it can be tested exactly. */
export class SilenceDetector {
  private readonly threshold: number;
  private readonly silenceMs: number;
  private readonly minSpeechMs: number;
  private readonly noSpeechMs: number;
  private startedAt: number | null = null;
  private speechStart: number | null = null;
  private lastLoud = 0;

  constructor(o: SilenceOptions = {}) {
    this.threshold = o.threshold ?? 0.02;
    this.silenceMs = o.silenceMs ?? 1300;
    this.minSpeechMs = o.minSpeechMs ?? 300;
    this.noSpeechMs = o.noSpeechMs ?? 8000;
  }

  feed(level: number, nowMs: number): SilenceVerdict {
    if (this.startedAt === null) this.startedAt = nowMs;
    if (level >= this.threshold) {
      if (this.speechStart === null) this.speechStart = nowMs;
      this.lastLoud = nowMs;
      return "speech";
    }
    if (this.speechStart !== null) {
      const spoke = this.lastLoud - this.speechStart;
      if (nowMs - this.lastLoud >= this.silenceMs) {
        if (spoke >= this.minSpeechMs) return "done";
        this.speechStart = null; // a blip (cough, click): start over
      }
      return "idle";
    }
    return nowMs - this.startedAt >= this.noSpeechMs ? "gave-up" : "idle";
  }
}

export interface RecordOptions {
  /** Hard cap; the recording stops by itself. */
  maxMs?: number;
  /** When set, stop automatically after the speaker finishes (hands-free). */
  autoStop?: SilenceOptions;
  /** Called once when the recording ended by itself (silence, give-up or cap). */
  onAutoStop?: (why: "silence" | "no-speech" | "limit") => void;
  onLevel?: (level: number) => void;
}

export interface Recording {
  /** Finish and return the audio. */
  stop: () => Promise<Blob>;
  /** Throw the audio away. */
  cancel: () => void;
}

export function micSupported(): boolean {
  return (
    typeof navigator !== "undefined" &&
    !!navigator.mediaDevices?.getUserMedia &&
    typeof MediaRecorder !== "undefined"
  );
}

function pickMime(): string | undefined {
  for (const m of ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"]) {
    if (MediaRecorder.isTypeSupported?.(m)) return m;
  }
  return undefined;
}

export async function startRecording(opts: RecordOptions = {}): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true },
  });
  const mime = pickMime();
  const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size > 0 && chunks.push(e.data);

  let ctx: AudioContext | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let capTimer: ReturnType<typeof setTimeout> | null = null;
  let finished = false;
  let autoWhy: "silence" | "no-speech" | "limit" | null = null;

  const cleanup = () => {
    if (timer) clearInterval(timer);
    if (capTimer) clearTimeout(capTimer);
    stream.getTracks().forEach((t) => t.stop());
    void ctx?.close();
  };

  const done = new Promise<Blob>((resolve) => {
    rec.onstop = () => {
      finished = true;
      cleanup();
      resolve(new Blob(chunks, { type: rec.mimeType || mime || "audio/webm" }));
    };
  });

  const fireAuto = (why: "silence" | "no-speech" | "limit") => {
    if (finished || autoWhy) return;
    autoWhy = why;
    opts.onAutoStop?.(why);
  };

  if (opts.autoStop || opts.onLevel) {
    try {
      ctx = new AudioContext();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const buf = new Uint8Array(analyser.fftSize);
      const detector = opts.autoStop ? new SilenceDetector(opts.autoStop) : null;
      timer = setInterval(() => {
        analyser.getByteTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += ((v - 128) / 128) ** 2;
        const level = Math.sqrt(sum / buf.length);
        opts.onLevel?.(level);
        const verdict = detector?.feed(level, performance.now());
        if (verdict === "done") fireAuto("silence");
        else if (verdict === "gave-up") fireAuto("no-speech");
      }, 50);
    } catch {
      /* level meter / silence detection unavailable: manual stop still works */
    }
  }
  capTimer = setTimeout(() => fireAuto("limit"), opts.maxMs ?? 60_000);

  rec.start();
  return {
    stop: () => {
      if (rec.state !== "inactive") rec.stop();
      return done;
    },
    cancel: () => {
      chunks.length = 0;
      if (rec.state !== "inactive") rec.stop();
      else cleanup();
    },
  };
}
