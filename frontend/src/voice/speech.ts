/** Reading answers aloud with this computer's own voices.
 *
 *  Browsers may also list "online" voices that send the text to a cloud
 *  service. BB4 only ever uses voices with `localService === true`; if none is
 *  installed it stays silent rather than falling back to a cloud voice. */

export function ttsSupported(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
}

export function localVoices(): SpeechSynthesisVoice[] {
  if (!ttsSupported()) return [];
  return window.speechSynthesis.getVoices().filter((v) => v.localService);
}

/** True if this computer has an offline voice BB4 is willing to use. */
export function hasOfflineVoice(): boolean {
  return pickVoice() !== undefined;
}

export function pickVoice(): SpeechSynthesisVoice | undefined {
  const local = localVoices();
  return (
    local.find((v) => /^en([-_]|$)/i.test(v.lang) && v.default) ??
    local.find((v) => /^en([-_]|$)/i.test(v.lang)) ??
    undefined
  );
}

/** Make text pleasant to hear: no citation markers, links or markdown noise. */
export function speakable(text: string): string {
  return text
    .replace(/\[(\d{1,3})\]/g, "")
    .replace(/https?:\/\/\S+/g, "a link")
    .replace(/[*_`#>]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function stopSpeaking(): void {
  if (!ttsSupported()) return;
  window.speechSynthesis.cancel();
}

/** Speak `text`. Resolves when finished (or stopped). Returns false immediately
 *  if there is no local voice, so callers can tell the user. */
export function speak(text: string): { started: boolean; done: Promise<void> } {
  const voice = pickVoice();
  const clean = speakable(text);
  if (!voice || !clean) return { started: false, done: Promise.resolve() };
  stopSpeaking();
  const u = new SpeechSynthesisUtterance(clean);
  u.voice = voice;
  u.lang = voice.lang;
  u.rate = 1.0;
  const done = new Promise<void>((resolve) => {
    u.onend = () => resolve();
    u.onerror = () => resolve();
  });
  window.speechSynthesis.speak(u);
  return { started: true, done };
}
