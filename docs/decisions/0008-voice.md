# 0008 — Voice: local speech-to-text, offline read-aloud, hands-free conversation

**Status:** accepted

## Context
The user wants to talk to BB4 and hear it answer. Constraints: free, local-first
(no audio to third parties), 4 GB GPU already used by the chat model, English.

## Decision
- **Speech-to-text is local.** `faster-whisper` (CTranslate2, CPU, int8) with
  `distil-small.en` (317 MB, MIT). Chosen after measuring the options: distilled
  Whisper is the best accuracy-per-second on CPU, and the English-only variant
  is more accurate for English than multilingual small.
- **Audio never leaves the machine or touches disk.** The browser records with
  `MediaRecorder` and POSTs the bytes to `127.0.0.1`; the backend decodes from
  memory and returns text only. Size capped at 8 MB / 120 s, one transcription
  at a time, wrong content types rejected before reading.
- **No hidden downloads.** The model is fetched once by an explicit command
  (`python -m bb4 voice-setup --yes`) that prints source, size and licence.
  Requests never download anything; status says exactly what is missing.
- **Browser speech recognition is deliberately not used:** Chrome/Edge send
  that audio to Google/Microsoft.
- **Reading aloud uses only offline voices** (`SpeechSynthesisVoice.localService`)
  from the operating system. Online "natural" voices send text to a cloud
  service; if no offline voice exists BB4 stays silent and says so.
- **Dictation fills the message box; it never sends.** You review, then send.
- **Voice conversation is hands-free but half-duplex:** listen (end of speech
  detected by silence) -> transcribe -> normal chat turn -> speak -> listen. It
  never listens while it speaks (no echo loop). Saying "stop" (or "goodbye",
  "end conversation") ends it; so does silence for three rounds, the End button,
  or leaving the screen.
- **Safety:** voice only produces chat text. It cannot trigger actions, and web
  search is always off during voice conversations (it stays a visible,
  per-message choice). Misheard words are therefore harmless text.

## Consequences
- Transcription runs on the CPU, competing with the 7B model's CPU share.
- A voice turn takes several seconds end to end (about 1.5 s transcription +
  ~3 s answer warm, plus speaking time); not instant like cloud assistants.
- Windows' built-in offline voices (David, Zira) are understandable but robotic.
- English only (language is fixed to "en" for speed and accuracy).

## Found while testing the real engine
Mocked unit tests all passed while every real recording failed: `faster-whisper
1.2` passes an argument that PyAV 19 removed. The dependency is now pinned
(`av>=11,<19`), model-load/API failures are reported as "engine problem" instead
of "bad recording", and `tests/test_voice_engine.py` exercises the real engine
(WAV and in-memory webm/opus) whenever the model is present.
