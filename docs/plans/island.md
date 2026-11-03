# Plan: BB4 Island

Goal: a small bar at the top of the screen (a "dynamic island") that gives quick
access to BB4 and the things around it: music with lyrics and a live equalizer,
the AI coding agents and their limits, a focus timer, a phone file tray,
clipboard and a quick note. It uses ideas seen in other island apps; all of the
code is written from scratch for BB4.

Each part is one commit with passing tests; tick a box only when its commit is
on `main`, so any session can resume from the first unticked part.

## Design (decided)

### Shell
- **Electron app in `island/`** (React + TypeScript + Vite, like `frontend/`).
  Reasons: a transparent, frameless, always-on-top window; global shortcuts;
  system-audio loopback for the equalizer; clipboard access. Node 20 is
  already a BB4 requirement. Tauri was considered (smaller), but it needs Rust
  and its Windows audio loopback is harder; we can look at it again later.
- It only talks to the BB4 backend at `127.0.0.1:8000`. All logic that does not
  need Electron (media, lyrics, agents, AI providers) lives in the Python
  backend so it is tested with pytest like the rest of BB4.
- `BB4.exe` starts the island next to the backend and stops it on Quit. A
  setting turns the island off.

### Window and animation (why it feels smooth)
- The OS window is created **once at its largest size** and never resized.
  Only the drawn shape inside it changes, so Windows never repaints a resizing
  window mid-animation. Transparent areas are click-through
  (`setIgnoreMouseEvents(true, { forward: true })`), so the window does not
  block clicks on whatever is under the empty space.
- One morphing container: width, height and corner radius animate with a
  **spring** (damped, slight overshoot, ~350 ms). The shape is one small
  isolated element (`contain: layout paint`), so changing its size is cheap;
  the content inside is laid out at its final size and only fades and scales
  in (`transform`, `opacity`, GPU, 60 fps). `prefers-reduced-motion` switches
  to plain fades.
- Hover detection asks "is the pointer over the island?" on every pointer move
  rather than trusting enter/leave events, because the content is swapped
  under the pointer and Electron only forwards moves while click-through.
- Four states: **Hidden** → **Resting pill** → **Peek** → **Expanded**
  (tabs: Home, Music, Agents, Chat, Focus, Tray, Clipboard, Note).

### Full screen, shortcut and auto-hide
- Every 500 ms a small check asks Windows whether something is full screen
  (`SHQueryUserNotificationState`, plus "does the foreground window cover the
  island's monitor") through `koffi` (an FFI library, no C++ build tools
  needed). Only the island's own monitor counts.
- When an app goes full screen, the island **slides up and hides**. It stays
  hidden until the **shortcut** (default `Ctrl+Alt+A`, changeable) drops it
  down.
- **Auto-hide:** 2 s after the last mouse movement over it or the last key
  press, the island retracts again (spring up, fade, slight shrink). The
  countdown pauses while the mouse is over it or you are typing in it.
- The same rule applies outside full screen if "Keep hidden until shortcut"
  is turned on in settings.

### Equalizer (6 bars, follows any audio)
- System audio comes from **WASAPI loopback**: Electron's
  `setDisplayMediaRequestHandler` with `audio: 'loopback'`, then `getDisplayMedia`
  in the island window. This captures whatever the PC plays (Spotify,
  YouTube, games), not just one app. Nothing is recorded or saved.
- Web Audio `AnalyserNode` (FFT 2048) is split into **6 bands spread on a log
  scale** (about 60 Hz, 160 Hz, 400 Hz, 1 kHz, 2.5 kHz, 6 kHz and up). Each
  bar rises fast and falls slowly so it looks lively without flickering, and
  it adapts to the volume so quiet songs still move.
- Bars are drawn with `scaleY` transforms. In silence they settle into six
  dots. Analysis stops while the island is hidden, which saves CPU.
- If loopback is not available, a gentle fake rhythm runs while media is
  playing, so the island never shows frozen bars.

### Music and lyrics
- **Now playing** comes from Windows' own media controls
  (`GlobalSystemMediaTransportControlsSessionManager`, through the
  `winrt-Windows.Media.Control` Python packages). No Spotify login or developer
  key is needed, and it works for any player. The backend has
  `/api/media/stream` (SSE: title, artist, album, cover, position, state) and
  `/api/media/control` (play/pause/next/previous/seek). Spotify comes first
  when several apps are playing.
- **Lyrics** come from **LRCLIB** (free, no account, a timestamp for every
  line), cached in SQLite (migration `0008_lyrics.sql`, "none found" retried
  after 7 days). Only title, artist, album and length are sent. Like web
  search, this stays **off until you switch it on** in settings, and the
  setting says what is sent.
- **Display (your idea):** the resting pill shows the line being sung in
  **small text (12 px, 85 % opacity)** between the cover and the equalizer.
  Each new line rolls up into place about 250 ms before it is sung, and the
  pill keeps the same size so nothing jumps. The Music tab shows the previous,
  current and next lines. When there is no line (an instrumental part, or no
  lyrics) the pill returns to cover + equalizer.

### Agents tab (Claude, ChatGPT/Codex, Antigravity)
- A **provider switcher with each one's own icon** sits where a fixed "Claude"
  label would be. Icons are read from the installed apps
  (`app.getFileIcon`), with Simple Icons (CC0) as a fallback, so no brand files
  are copied.
- **Activity** (busy, done, waiting for permission): Claude Code hooks post to
  `/api/agents/events`. They are added to your Claude settings only if you
  agree, and are removed cleanly.
- **Limits:**
  - **Claude:** five-hour and weekly use from the `rate_limits` field Claude
    Code gives its status-line command. BB4 adds its status line only if you
    have none of your own.
  - **Codex:** rate-limit info from the session logs in `~/.codex/sessions`
    (the exact format is checked in part 9).
  - **Antigravity:** no usage feed is known. The island shows "unknown" and
    marks it limited when you say so or when a limit error is seen. Part 9
    checks this first.
- **While an agent works, the pill widens** into a status bar: on the left the
  agent's icon (Claude's asterisk, gently spinning) and what it is doing in
  one word ("Reading", "Editing", "Running", "Thinking"); in the middle the
  eyes, still following the mouse (they turn orange while busy, blue when
  done, red on an error); on the right the time it has been working ("3:16").
  When it finishes, the eyes go happy for a moment and the pill shrinks back.
- **When one is at its limit:** the island shows which ones still have room
  and when the limited one resets. One click opens the next one and copies a
  short handoff (task, files, last step) to the clipboard. A running session
  cannot be moved between tools by itself.

### BB4's own chat: choose the "brain", with fallback
- A **Brain** option in Assistant settings, with icons: **Local** (Ollama,
  default), **Claude**, **ChatGPT**, **Gemini**. You set an order, and when a
  brain hits its limit (or is unavailable), the turn retries on the next one.
  Each answer shows the icon of the brain that wrote it.
- These are new `LLMProvider` adapters (`bb4/llm/`) that run the official CLIs
  you are already signed into, so no API keys are needed:
  `claude -p --output-format json`, `codex exec --json`, `gemini -p`. A
  `FallbackProvider` wraps the ordered list and recognises limit errors.
- Antigravity has no headless mode. The Gemini CLI uses the same Google
  account, so it stands in for it in chat (to be confirmed with you).
- **Privacy:** a cloud brain sends your message and the notes BB4 found to that
  company. It is opt-in, never the default, and labelled on every answer. The
  decision gets an ADR (`0014-cloud-brains.md`).

### Tray: phone ↔ PC without a third-party server
- When you open **Phone** in the Tray tab, BB4 starts a **temporary second
  listener on your local network**: a random port, a random 128-bit token
  inside the QR link, stopping after 10 minutes or when the panel closes.
  Your phone's browser opens a small page served by BB4 to send and receive
  files (no app to install). Received files go to `Downloads\BB4` and show up
  in the tray.
- Both devices have to be on the same Wi-Fi. Windows Firewall asks once.
- The main BB4 API stays on `127.0.0.1`. This listener is the one deliberate
  exception, so it gets an ADR (`0015-lan-file-drop.md`).
- A **Quick Share** button opens Windows' own Quick Share (installed on this PC)
  as a second option for Android phones.

### Small tabs
- **Home:** time, date, battery, CPU/RAM, Wi-Fi/Bluetooth state. Weather
  (Open-Meteo, no key) and the next calendar event (a pasted `.ics` link) are
  each opt-in.
- **Focus:** a Pomodoro timer with a ring on the pill and a chime. When time is
  up the island peeks for 2 s.
- **Clipboard:** the last 10 copied texts, kept in memory only (never written
  to disk). Click one to copy it again, or pin it to the note.
- **Note:** one quick note, saved as a BB4 note in an "Inbox" project, so it
  shows up in search and chat.
- **Chat:** a compact BB4 chat (the existing `/api/chats`), with the brain
  icon.

## Parts
- [ ] **1. Island shell:** `island/` Electron + React app, fixed-size
      transparent window, click-through, the four states, spring morph
      animation, BB4.exe starts and stops it.
- [ ] **1b. Notch and eyes:** the island hangs from the top edge like a notch
      (flat top, curved joins). Two glowing eyes always live on it: they blink
      at uneven times, follow the cursor across the whole screen, drift slowly
      through every colour, and show moods (calm, happy, love, surprised,
      curious, suspicious, angry, sad, sleepy) by moving SVG eyelids. Hover =
      happy, idle 45 s = sleepy (waking = surprised), one poke = startled,
      four quick pokes = angry. Home has a mood picker to try them all.
- [ ] **1c. Eyes, more alive:** any input counts as activity (Windows' last-
      input time, keys never read), so typing keeps them awake; a playing video
      or song too. Shaking the mouse fast left and right makes them dizzy.
- [ ] **2. Full screen and shortcut:** full-screen check (koffi), hide/show,
      `Ctrl+Alt+A` peek, 2 s auto-hide with pause-on-hover, changeable
      shortcut.
- [ ] **3. Equalizer:** loopback capture, 6 log bands, rise/fall smoothing,
      volume adaptation, dots in silence, stops while hidden, fallback.
- [ ] **4. Media:** backend media session (winrt), SSE stream, controls,
      cover; Music tab and pill.
- [ ] **5. Lyrics:** LRCLIB client + cache migration, opt-in setting, line
      timing, small rolling line on the pill, three lines on the Music tab.
- [ ] **6. Home tab:** clock, system stats, Wi-Fi/Bluetooth, opt-in weather
      and calendar.
- [ ] **7. Focus, clipboard, note.** Focus: a scroll-wheel picker for hours
      and minutes (the numbers above and below fade out), presets 5 / 15 / 25 /
      50 min, Reset and Start, "Done at 2:39 AM", a ring on the pill while it
      runs, a peek and the eyes cheering when it ends.
- [ ] **8. Chat tab** on the existing chat API: the eyes large in the middle,
      "What can I do for you?", quick actions (Explain, Check my spelling,
      Translate, Summarize; they work on the clipboard's text), a message box
      with a mic. **Live talk:** hold the mic or say a turn, BB4 answers out
      loud in the voice chosen in the island's Settings (reuses BB4's local
      speech-to-text and Kokoro/Piper voices). The eyes look "thinking" while
      it answers and the mouth-less face "speaks" with a soft glow pulse.
- [ ] **9. Agents tab:** check the Codex and Antigravity limit sources first,
      then hooks + events API, usage rings, provider switcher with icons,
      handoff to the next one. **Agent page** (tap the agent on Home): its icon
      and project, a big timer of how long it has been working, what it is
      doing in words ("Making changes · step 2 of 4"), a four-step bar Read /
      Edit / Test / Done, and its last actions ("Edited bridge.ts", "Read
      look.ts") with ticks. Home gets an agent card while one works.
- [ ] **10. Cloud brains + fallback** in BB4 chat, ADR 0014.
- [ ] **11. Phone tray over the local network**, Quick Share button, ADR 0015.
- [ ] **12. Measure:** idle CPU < 1 %, equalizer running < 3 %, memory
      budget, README, `docs/limitations.md`.
- [ ] **13. BB, the companion** (after 11). BB is a small rounded square
      with the island's eyes, drawn in its own transparent click-through window
      so it can move anywhere on screen:
  - **Away:** after a while without keyboard or mouse (and nothing playing
    full screen), BB leaves the notch and drifts around the screen on little
    wings, now and then looking at things; any input and it flies home.
  - **Moods from what you do:** happy or curious while you work or watch
    something (input, a playing video), sleepy when away long.
  - **Music:** bobs to the beat (the equalizer's bass band) and now and then
    dances with happy music: a hop, a spin, a silly wiggle. The genre, where
    the player reports one, colours its moods (calm for ambient, bouncy for
    pop and dance). When the song changes it zips over to the music controls
    as if it pressed Next.
  - **Delivering files** (Tray): sending to the phone, BB grabs the file,
    flies off with it and comes back empty-handed; receiving, it flies off
    empty-handed and comes back carrying the file.
  - Never covers what you click: click-through, and it moves aside from the
    pointer.

## Later ideas (same peek mechanism)
- Peek for 2 s when the song changes, when a timer ends, or when an agent needs
  permission (with Allow/Deny right in the island).
- Volume / brightness indicator that replaces Windows' own.
- Lyrics translation with the local model.

## Bigger model ("more parameters") later
BB4 can already switch models (`/api/llm/model`) and measure them
(`python -m bb4 eval --model ...`), so an upgrade is a pull, an eval run and a
setting:
- On the current **RTX 3050 4 GB**, 7–8B models at 4-bit are the comfortable
  maximum. `qwen3:8b` is the first one to measure against `qwen2.5:7b`.
- A 14B model (`qwen2.5:14b` / `qwen3:14b`, ~9 GB) runs with part of it on the
  CPU: smarter, but a few words per second. Measure before switching.
- With a 12–16 GB GPU, 14B models run fully on the GPU.
- Cloud brains (part 10) give much larger models whenever you choose them.

## Needs the user
- Confirm the Gemini CLI as the chat stand-in for Antigravity (part 10), and
  install the CLIs you want to use there (`codex`, `gemini`).
- Allow the Claude Code hooks/status line when asked (part 9).
- Allow the Windows Firewall prompt the first time you use Phone (part 11).
