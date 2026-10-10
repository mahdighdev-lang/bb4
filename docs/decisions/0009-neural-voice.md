# 0009 — Natural-sounding voice (local neural text-to-speech)

**Status:** accepted (extends ADR 0008)

## Context
Reading answers aloud used the operating system's offline voices (Microsoft
David/Zira): private but robotic. The goal is a more natural voice without
sending any text to a cloud service and without cost.

## Options measured (RTX 3050 4 GB laptop, CPU synthesis, same three sentences)
| Engine / voice | Size | Real-time factor | Round-trip word error* |
|---|---|---|---|
| Kokoro 82M int8, af_heart / af_bella / am_michael | 88 + 27 MB | ~0.28 | 3.8% |
| Kokoro bf_emma / bm_george (UK) | (same pack) | ~0.28 | 2.9% / 1.3% |
| Piper en_US-ryan-high | 115 MB | ~0.15 | 2.6% |
| Windows David / Zira (baseline) | built in | n/a | n/a |

\* Samples were transcribed back by the speech recognizer and compared with the
text; most of the error is number-to-words normalisation. This proves the voices
are **intelligible**. Naturalness cannot be measured automatically and was not:
the user chooses by ear in the app (Assistant page, "Play sample").

Real-time factor below 1 means speech is generated faster than it plays, so
sentence-by-sentence pipelining keeps up.

## Decision
- **Both engines are supported** behind one `Synthesizer` interface; voices
  appear automatically for whichever model files are present. Default voice
  `kokoro:af_heart`; the user's choice is stored in `app_settings`.
- **No hidden downloads.** `python -m bb4 voice-setup --tts [kokoro|piper-ryan]
  --yes` prints URLs, licence and destination, then downloads with exact-size
  verification. Requests never download.
- **Synthesis is local and the text is not stored or logged**
  (`POST /api/voice/speak` returns a WAV with `Cache-Control: no-store`).
  Input is limited to 1,000 characters per request.
- **Sentence pipelining in the browser:** the answer is split into sentences;
  while sentence N plays, N+1 is synthesised. A long answer starts after the
  first sentence, not after the whole text.
- **Fallback order:** neural voice -> offline system voice -> silence. A cloud
  (`localService === false`) voice is never used.
- Optional extra: `pip install -e ".[tts]"` (kokoro-onnx, piper-tts); models live
  in `data/models/tts` (git-ignored).

## Consequences
- Synthesis competes for CPU with the 7B model and speech recognition. The first
  sentence of an answer needs ~1-2.5 s of synthesis before it can play.
- Kokoro and Piper voice licences differ: the Kokoro weights are Apache-2.0; the
  Piper engine is MIT but each Piper voice carries its dataset's own terms (see
  its model card). Fine for personal local use; check before redistributing.
- English only for now (voices and phonemizer language are English).
- The labels "natural" is a judgement the user makes by ear; I could not hear
  the output.
