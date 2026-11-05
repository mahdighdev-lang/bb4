// The island's voice: listening (your microphone, until you stop talking) and speaking (BB4's
// own voice). Both are done by BB4 on this PC: speech to text and its neural voices.
import { bridge } from "./bridge";
import { onSoundSettings, soundSettings } from "./sound";

/** Splits text into pieces BB4 can speak (it takes up to 1,000 characters), at sentence ends. */
export function speakable(text: string, max = 900): string[] {
  const plain = text
    .replace(/```[\s\S]*?```/g, " (code) ")    // code is for reading, not listening
    .replace(/[*_#>`]/g, "")
    .replace(/\[(\d+)\]/g, "")                // source numbers like [1]
    .replace(/\s+/g, " ")
    .trim();
  const sentences = plain.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g) ?? [];
  const pieces: string[] = [];
  let current = "";
  for (const s of sentences) {
    if ((current + s).length > max && current) {
      pieces.push(current.trim());
      current = "";
    }
    current += s.length > max ? s.slice(0, max) : s;
  }
  if (current.trim()) pieces.push(current.trim());
  return pieces;
}

export interface Speaking {
  done: Promise<void>;
  stop(): void;
}

// What BB is saying right now: switching to Silent (Settings) stops it mid-sentence.
const talking = new Set<Speaking>();
onSoundSettings(s => {
  if (s.silent) talking.forEach(t => t.stop());
});

/** Says `text` in BB4's voice, sentence by sentence (the next one is prepared while one plays).
 *  While BB is silent (Settings → Silent) it says nothing and is done at once. */
export function speak(text: string, voice?: string): Speaking {
  if (soundSettings().silent) return { done: Promise.resolve(), stop() {} };
  let stopped = false;
  let audio: HTMLAudioElement | null = null;
  const fetchPiece = async (piece: string) => {
    const r = await bridge().apiAudio("/api/voice/speak", { json: voice ? { text: piece, voice } : { text: piece } });
    return r.ok && r.bytes ? new Blob([r.bytes as Uint8Array<ArrayBuffer>], { type: r.contentType ?? "audio/wav" }) : null;
  };
  const done = (async () => {
    const pieces = speakable(text);
    let next = pieces.length ? fetchPiece(pieces[0]) : null;
    for (let i = 0; i < pieces.length && !stopped; i++) {
      const blob = await next;
      next = i + 1 < pieces.length ? fetchPiece(pieces[i + 1]) : null;
      if (!blob || stopped) continue;
      const url = URL.createObjectURL(blob);
      try {
        audio = new Audio(url);
        await new Promise<void>(resolve => {
          audio!.onended = () => resolve();
          audio!.onerror = () => resolve();
          void audio!.play().catch(() => resolve());
        });
      } finally {
        URL.revokeObjectURL(url);
      }
    }
  })();
  const speaking: Speaking = {
    done,
    stop() {
      stopped = true;
      audio?.pause();
      audio?.dispatchEvent(new Event("ended")); // a paused sentence never ends by itself: finish it
    },
  };
  talking.add(speaking);
  void done.finally(() => talking.delete(speaking)).catch(() => {});
  return speaking;
}

export interface Listening {
  /** Your words as a recording, or null if you said nothing. */
  done: Promise<Blob | null>;
  stop(): void;
}

const SPEECH_LEVEL = 0.025;   // louder than this (RMS) counts as talking
const END_SILENCE_MS = 1200;  // this long quiet after talking: you're done
const NO_SPEECH_MS = 8000;    // nothing said for this long: give up
const MAX_MS = 30_000;

/** Records from the microphone until you stop talking. `onLevel`: your loudness, 0..1. */
export function listen(onLevel?: (level: number) => void): Listening {
  let stopRequested = false;
  let finish: () => void = () => {};
  const done = (async () => {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    context.createMediaStreamSource(stream).connect(analyser);
    const recorder = new MediaRecorder(stream, { mimeType: "audio/webm;codecs=opus" });
    const chunks: Blob[] = [];
    recorder.ondataavailable = e => e.data.size && chunks.push(e.data);
    const stopped = new Promise<void>(resolve => (recorder.onstop = () => resolve()));
    recorder.start(250);

    const samples = new Float32Array(analyser.fftSize);
    const started = Date.now();
    let spokeAt = 0, quietSince = 0;
    await new Promise<void>(resolve => {
      finish = resolve;
      const check = () => {
        analyser.getFloatTimeDomainData(samples);
        let sum = 0;
        for (const s of samples) sum += s * s;
        const level = Math.sqrt(sum / samples.length);
        onLevel?.(Math.min(1, level * 8));
        const now = Date.now();
        if (level > SPEECH_LEVEL) {
          spokeAt ||= now;
          quietSince = 0;
        } else if (spokeAt) {
          quietSince ||= now;
        }
        const over = stopRequested || now - started > MAX_MS || (!spokeAt && now - started > NO_SPEECH_MS)
          || (spokeAt && quietSince && now - quietSince > END_SILENCE_MS);
        if (over) resolve();
        else setTimeout(check, 50);
      };
      check();
    });
    recorder.stop();
    await stopped;
    stream.getTracks().forEach(t => t.stop());
    void context.close();
    onLevel?.(0);
    return spokeAt ? new Blob(chunks, { type: "audio/webm" }) : null;
  })();
  return {
    done,
    stop() {
      stopRequested = true;
      finish();
    },
  };
}

/** Your recording as text (BB4's speech to text), or null. */
export async function transcribe(recording: Blob): Promise<string | null> {
  const bytes = new Uint8Array(await recording.arrayBuffer());
  const r = await bridge().apiAudio("/api/voice/transcribe", { bytes, contentType: "audio/webm" });
  const text = (r.data as { text?: string } | null | undefined)?.text?.trim();
  return r.ok && text ? text : null;
}

/** Saying one of these ends a voice conversation. */
export const isGoodbye = (text: string) => /^\W*(stop|bye|goodbye|that'?s all|end( the)? (talk|conversation))\b/i.test(text);
