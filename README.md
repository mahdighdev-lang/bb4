# BB4 Agents

**This folder is BB4 Agents**, a copy of BB4 that is only the island, with chat through your
coding agents instead of a local model:

- **No Ollama, no browser page, no BB4 chat.** The web UI (`frontend/`) is gone, nothing starts
  or waits for Ollama, and the island's globe button and the tray's "Open BB4" are gone.
- **Chat** (the island's Chat tab, quick actions and voice included) asks your agents in the
  order you set on the Agents tab: the first one with room answers, and when one is at its limit
  or signed out the next one does. Each answer shows which agent wrote it. Claude needs a
  one-time sign-in (`claude`, then `/login`); Codex uses the Codex app's own codex.exe.
- **Runs beside BB4:** port 8010 (BB4 uses 8000), its own island settings
  (`%APPDATA%\bb4-agents-island`), its own database in `data\`, and its own launcher,
  `BB4-Agents.exe` (build it with `scripts\build-exe.ps1`). Only run one of the two islands at
  a time, as both sit at the top of the screen.
- Voice and speech use the models BB4 already downloaded (`.env` points at BB4's `data\models` folder).
- It's the `agents-only` branch of a clone of the BB4 folder; the rest of this README describes BB4.
- **On a Mac:** see [macOS](#macos) right below (the `macos` branch).

## macOS

BB4 Agents also runs on a Mac (macOS 13 Ventura or later), **from source**: no installer, nothing
downloaded that Gatekeeper could stop. Windows keeps working exactly as before; the Mac uses its
own versions of the parts that ask the system something. **Status:** written and unit-tested on
Linux with sample outputs of the macOS tools; not yet run on a real Mac (see "What to check on a
Mac" below).

### Install and start

**Step-by-step guide for someone new to it (getting the code from this private repository,
permissions, what to try): [docs/macos-install.md](docs/macos-install.md).** In short:

Needs Python 3.11+ and Node 20+. macOS's own `/usr/bin/python3` is too old; Homebrew's is fine.
The repository is private, so cloning needs a GitHub account with access to it (or a zip of the
`macos` branch from its owner):

```bash
brew install python node
git clone -b macos https://github.com/zeronotzero/BB4-agents.git ~/BB4-Agents
cd ~/BB4-Agents
scripts/start-bb4.sh
```

The first start creates `backend/.venv`, installs the island (Electron, about 100 MB) and builds
it, then starts the backend on `127.0.0.1:8010` and the island. Later starts take seconds.
**Ctrl+C** in Terminal, or **Quit BB4 Agents** in the island's menu-bar item (BB4's icon at the
top right), stops both. `scripts/start-bb4.sh --help` lists the options (`--port`, `--no-island`).

- **BB4 Agents.app (recommended):** `scripts/build-mac-app.sh` makes a double-clickable launcher
  in the folder (it must stay there). Started from it, macOS's permission prompts say
  "BB4 Agents" instead of "Terminal". Messages go to `~/Library/Logs/BB4 Agents/app.log`.
- **Start at login:** in the island's Settings (or the menu-bar item). It adds a LaunchAgent,
  `~/Library/LaunchAgents/com.bb4.agents.plist`, that opens BB4 Agents.app (or runs the start
  script); macOS lists it under System Settings → General → Login Items. Turning it off deletes
  the file.
- The island's settings and `island.log` are in `~/Library/Application Support/bb4-agents-island`.
- Settings in `.env` work as on Windows (`BB4_ISLAND=off`, `BB4_ISLAND_SHORTCUT`,
  `BB4_ISLAND_KEEP_HIDDEN`), plus the Mac's own: `BB4_ISLAND_NOTCH`, `BB4_ISLAND_NOTCH_WIDTH`,
  `BB4_ISLAND_EQUALIZER`, `BB4_ISLAND_AUDIO_DEVICE`, `BB4_SPOTIFY_COVERS` (below).

### The notch

On a MacBook with a camera notch, the island **grows out of the notch**: it sits at the very top,
centred on the notch, every shape gets the notch's height on top with the content below it, and
the resting pill is a little wider than the notch, so the camera never hides BB's eyes and no
sliver of notch shows beside the pill. Electron doesn't report the notch, so BB4 recognises it
(the Mac's own screen, with a notch-tall menu bar or the notched screens' shape) and estimates its
width (about an eighth of the screen's width in points). `BB4_ISLAND_NOTCH=under` hangs a plain
island just below the notch instead; `off` ignores it; `BB4_ISLAND_NOTCH_WIDTH=200` sets the width
in points if the estimate is off. Macs and external displays without a notch get the island at the
top, over the menu bar, like on Windows. The island is above the menu bar, on every Space, and has
no Dock icon.

### Permissions macOS asks for

Each is asked once, for the app that started BB4 (BB4 Agents.app, Terminal or iTerm), and can be
changed in System Settings → Privacy & Security:

| What | Permission | Without it |
|---|---|---|
| What's playing (Spotify, Music) and their controls | **Automation** → Spotify / Music | Music shows "macOS didn't allow BB4 to read your music app" |
| Restart and Shut down buttons | **Automation** → System Events | those two buttons do nothing (Sleep still works) |
| The equalizer's bars (the Mac's own sound) | **Screen & System Audio Recording** | the clock stays instead of the bars; BB4 doesn't ask again once you said no |
| Glass "App behind" | **Screen & System Audio Recording** | the glass shows no app |
| Voice on the Chat page | **Microphone** | dictation and voice talk don't work |
| The phone Tray | the **firewall** (only if it's on) asks whether Python may accept incoming connections | the phone can't connect |

Nothing is recorded: the sound is only measured for the bars, as on Windows. After allowing Screen
& System Audio Recording, quit BB4 Agents and start it again.

### What works differently, and what doesn't

- **What's playing** comes from **Spotify and Apple's Music app only**, through `osascript`
  (they are never opened by BB4, only asked while running). macOS has no public "now playing" for
  every app the way Windows' media controls have, so YouTube in a browser, VLC and others don't
  show; the Music page says so. Music's artwork comes from the app. Spotify only gives an address
  of its cover on its own image server (`i.scdn.co`), the same picture the Spotify app shows; BB4
  fetches that one picture from there (nothing else is sent). `BB4_SPOTIFY_COVERS=off` stops it.
- **Equalizer:** the Mac's sound comes through ScreenCaptureKit (macOS 13+). If this Electron or
  macOS can't give it, or you'd rather not allow screen recording, the bars are hidden and the
  clock stays (`BB4_ISLAND_EQUALIZER=off` never asks). **Option: a virtual audio driver.** Install
  [BlackHole](https://github.com/ExistentialAudio/BlackHole) (`brew install blackhole-2ch`), open
  Audio MIDI Setup, make a **Multi-Output Device** with your speakers and BlackHole 2ch, choose it
  as the Mac's output, and set `BB4_ISLAND_AUDIO_DEVICE=BlackHole` in `.env`. The island then
  measures that input (it asks for the Microphone permission instead) and never asks for screen
  recording. With a Multi-Output Device the Mac's volume keys don't work; that's macOS.
- **Power:** Sleep (`pmset sleepnow`), Restart and Shut down (through System Events, like the
  Apple menu: apps with unsaved work may ask first). There is **no Hibernate** on a Mac.
  **Quit BB4**, under them, closes BB4 completely and leaves the Mac on, like the menu-bar
  item's Quit BB4 Agents.
- **Home:** Wi-Fi from `system_profiler` and `networksetup`; since macOS 14.4 the network's name
  needs Location Services, so it may show as "Wi-Fi connected" without a name. Bluetooth from
  `system_profiler`, the battery from `pmset` (a Mac without a battery shows none).
- **Tray (phone ↔ Mac):** works the same; the address is found with `networksetup`, `ipconfig`
  and `route`, Wi-Fi first, never a VPN's tunnel. **Open AirDrop** replaces Quick Share (for
  iPhones and other Macs; AirDrop saves into Downloads, not `Downloads/BB4`).
- **Agents:** Claude Code (`~/.claude`) and Codex (`~/.codex`) are read the same way. The `claude`
  and `codex` tools are looked for on your PATH, in Homebrew's folders and `~/.local/bin`, and
  Codex also inside `/Applications/Codex.app`. Antigravity is looked for in `~/.gemini/antigravity`
  and `/Applications/Antigravity.app`; if its Mac version keeps its data elsewhere, it shows as not
  on this computer rather than guessing. Agent chats start in
  `~/Library/Application Support/BB4/agent-chat`.
- **Glass:** the wallpaper can't be read on a Mac, so that choice isn't offered; "App behind" and
  the accent colour work.
- **Keys:** the shortcut is ⌃⌥A (Control+Option+A) unless changed. ⌘W can't close the island.
- **Not on a Mac yet:** BB4's voice models need `python -m bb4 voice-setup` in this folder (the
  `.env` paths in the top section are Windows paths).

### A .dmg (optional)

`cd island && npm run dist:mac` (on a Mac) builds `island/release/BB4 Agents-*.dmg` with
electron-builder (fetched by `npx` at a fixed version). The app in it holds only the island: run
`scripts/start-bb4.sh` once in your BB4 Agents folder, and the app then finds that folder and
starts the backend itself. It is **signed ad hoc only and not notarized**: built on your own Mac
it opens normally, but a downloaded copy is stopped by Gatekeeper (right-click → Open, or System
Settings → Privacy & Security → Open Anyway). A warning-free download needs an Apple **Developer
ID** certificate (Apple Developer Program) and **notarization** (`notarytool`); neither is set up.
Running from source, as above, never needs either.

### What to check on a Mac

These parts could only be unit-tested with sample outputs; the first run on a Mac is their real
test: the window list and idle time through koffi (full-screen hiding, BB coming out), the
equalizer through ScreenCaptureKit, the notch placement and its width estimate, AppleScript
answers from Spotify and Music (and Music's artwork), the Wi-Fi/Bluetooth/battery parsers, Codex's
place inside Codex.app, AirDrop's window, Start at login, and typing in the island (Chat) after
clicking it.

# BB4

Local-first personal AI desktop assistant for Windows. Runs as a local web app
(FastAPI + SQLite backend, React + TypeScript frontend). The backend listens on
`127.0.0.1` only.

**Status:** Milestone 1 (projects, notes, actions, search, API, UI) complete.
Milestone 2 (local file indexing with explicit folder permissions) complete.
Milestone 3 (local, free LLM assistant via Ollama) complete and verified
end to end on an RTX 3050 4 GB. Default model: `qwen2.5:7b`, chosen by a
measured comparison against `llama3.2:3b` (ADR 0007). See `docs/decisions/` and `docs/limitations.md`.

## Setup (backend)

Requires Python 3.11+.

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python -m pip install -e ".[dev]"
.\.venv\Scripts\python -m pytest
```

## Quick start (Windows)

**Double-click `BB4.bat`.** It checks everything, starts the local model server
(Ollama) if it isn't running, starts BB4, and opens it in your browser at
<http://127.0.0.1:8000>. Close the window to stop BB4.

- **`BB4.exe`** does the same with the BB4 icon and no console window: it sits
  in the system tray (right-click: **Open BB4** / **Quit BB4**). It is a small
  launcher, not a self-contained installer: it must stay in this folder. Rebuild
  it with `scripts\build-exe.ps1` (uses the C# compiler built into Windows; to
  change the icon, replace `assets\bb4.ico` first). Windows SmartScreen may warn
  about it once because it isn't code-signed.
- First run creates the Python environment and builds the UI by itself
  (needs Python 3.11+ and Node 20+ installed).
- Use another port with `BB4.bat -Port 8001`.
- BB4 only listens on this computer (`127.0.0.1`); nothing is exposed to your
  network.
- It is a launcher, not an installer: the project folder must stay where it is.

## BB4 Agents (a separate copy)

BB4 Agents is a copy of BB4 that is only the island, with chat through your coding
agents instead of the local model. It is a git clone of this folder on its own branch,
`agents-only`. What it changes compared with BB4:

- **No local model, browser page or BB4 chat.** The web UI (`frontend/`) is removed, nothing
  starts or waits for Ollama (embedding search and the coding model are off), and the island's
  globe button and the tray's "Open BB4" are gone.
- **Chat answers come from the agents.** The island's Chat tab (quick actions and voice talk
  included) calls `POST /api/agents/chat`: the agents are asked in your order, the first with
  room answers, and the next one answers when one is at its limit or signed out. Each answer
  shows the agent that wrote it and any it passed over. An **Answers from** switch (Claude /
  Codex) above the ask box picks which one goes first.
- **Faster Codex chats:** Codex runs with `--ignore-user-config` (without the Codex app's
  plugins and helper servers) and low reasoning: a one-word answer went from about 36 s to 20 s.
- **Note page:** **Clear** (tap twice) and **Save to a folder…** (Windows' Save dialog, a .txt or
  .md file). Only in BB4 Agents for now.
- **Runs beside BB4:** port 8010, its own island settings and single-instance lock
  (`%APPDATA%\bb4-agents-island`), its own database (`data\` there; the weather city, calendar,
  lyrics, voice and agent order were copied over), and its own launcher `BB4-Agents.exe` with a
  "Quit BB4 Agents" tray item. Voice uses BB4's speech models (its `.env` points at
  BB4's `data\models` folder). Run only one of the two islands at a time.

## Island (in progress)

BB4 also starts a small bar at the top of your screen, the **island**. Hover it to
peek, click it to open its pages, and press **Esc** or click elsewhere to close it.
Its empty parts let clicks through, it never takes focus until you click it, and it
closes by itself when BB4 stops. The pages are filled in step by step; see
`docs/plans/island.md`.

- Its two eyes blink, follow your mouse and show moods (try them on its Home page;
  poke them a few times and they get angry).
- **Music:** whatever plays on this PC (Spotify, YouTube in a browser, any player)
  shows on the island with its cover, read from Windows' own media controls: no
  login, nothing sent anywhere. Hover to see the song, click for the Music page
  with play/pause, skip and a seek bar. Six bars dance to the sound. The start
  script installs the small packages this needs (`pip install -e ".[media]"`).
- **Lyrics** (off until you press **Lyrics** on the Music page): the line being sung
  shows small on the island, and three lines on the Music page. They come from
  [LRCLIB](https://lrclib.net) (free, no account); only the song's title, artist,
  album and length are sent, once per song, and kept in the local database.
- **Power and greetings:** the ⏻ in the open island's header offers Sleep, Hibernate,
  Restart and Shut down (tap twice); BB says a short goodbye first. **Quit BB4**, under them,
  closes BB4 completely, backend and island with all of their processes, and leaves the PC on;
  the tray's Quit does the same. Open BB4 again with `BB4-Agents.exe` or `BB4.bat`. With **Start BB4 with
  Windows** (Settings) BB4 and the island start at sign-in (`BB4.exe --background`, no
  browser) and BB says hello. **Quiet hello and goodbye** (Settings) makes both a line on
  the pill with a happy dance instead, with no voice or sound.
- **The full page:** the globe beside the talk button on the Chat page opens BB4 in your
  default browser. With the island on, BB4 no longer opens the browser at start.
- If the notch ever vanishes, `%APPDATA%\bb4-island\island.log` says why.
- **What it costs:** at rest the island uses about 1–3 % of a 16-thread PC's CPU and about
  310 MB, the backend about 330 MB. The measurements, and what was changed to get there, are in
  `docs/limitations.md` ("Island: what it costs the PC").
- **Home:** the time, weather, what's playing, battery, CPU, memory, Wi-Fi,
  Bluetooth and your next three events this week. Weather (Open-Meteo, free, no
  key) and events (your calendar's secret iCal address, read-only, kept on this PC)
  are off until you set them under **Settings** (the gear in the open island).
- **Chat:** ask BB4 without opening the browser (the island's own conversation, "Island",
  also in BB4's chat list). Quick actions use what you copied last: Explain, Check my
  spelling, Translate, Summarize. The mic dictates into the box; the wave button starts a
  **voice conversation**: you speak, BB4 answers out loud in its voice (chosen in
  Settings), then listens again until you say "stop". Answers that arrive while you're
  elsewhere peek with "BB4 answered". Speech recognition and voices are BB4's own, on this PC.
- **Agents:** Claude (Claude Code), ChatGPT · Codex and Antigravity, read only from the
  files those apps keep on this PC (nothing is changed or sent anywhere). While one works,
  the pill widens: its mark and what it's doing ("Reading", "Editing", "Testing") on the
  left, the eyes (orange) in the middle, how long it has been working on the right. When it
  finishes BB peeks with "Claude is done" and its happy chatter. The Agents tab has a tab per
  agent with its usage beside its name; each one opens a **chat** with that agent right in the
  island. Claude answers through Claude Code's `claude` tool (sign in once: run `claude`, then
  `/login`), Codex through the codex.exe that comes with the Codex app. Your message goes to
  that company, like typing it in their app; the agent starts in an empty folder of BB4's own and
  can read but not change your files. If one is at its limit, BB4 offers to ask the next one with
  room. Antigravity can only be asked inside its own app. The **Agent page** (tap a working agent
  on Home's Agents card, or its orange bar above the chat) shows the task, a big timer,
  Read / Edit / Test / Done and its last actions; **Hand off** copies a short note (task, folder,
  what was done) to paste into the next one. **Use first** sets the one BB4 tries first.
  What can be read: Claude Code's live status and steps (`~/.claude/sessions`,
  `~/.claude/projects`) and a limit error it showed, but not its usage numbers (Claude Code
  gives those only to a status-line command); Codex's used % and reset time from its logs
  (`~/.codex/sessions`, as of the last time you used it); Antigravity's current conversation
  and its step count (`~/.gemini/antigravity`), but no usage, so say "It's at its limit"
  when it tells you (it then counts as limited for 5 hours).
- **Focus:** a timer with scroll wheels and 5/15/25/50 min presets; it keeps running
  with the island closed (a ring and the time left on the pill) and peeks when time is up.
- **Clipboard:** your last 10 copied texts, in memory only (never saved; copies that
  password managers mark private are skipped). Click one to copy it again. **Pin** a
  text to keep it for good: pins are saved in BB4 and stay after a restart.
- **Note:** one quick note, saved into BB4 as you type (an "Inbox" project), so BB4's
  search and chat find it.
- **Tray (phone ↔ PC):** press **Connect your phone** and scan the QR code with the phone's
  camera: its browser opens a small BB4 page to send files to the PC and save files you added
  with **Add files…**. No app, no account, no server in between: both just need to be on the
  same Wi-Fi (Windows Firewall asks once to allow BB4 on private networks). Files from the phone
  land in `Downloads\BB4` and peek on the island. It stops after 10 minutes unused or when you
  press Stop; a small phone shows on the pill while it's on. The link carries a random token,
  but the files travel unencrypted over your Wi-Fi, so use it on networks you trust (ADR 0015).
  If the phone opens the link but it never loads, Windows Firewall is blocking it (it blocks all
  incoming connections on networks marked **Public**, which a phone's hotspot usually is). Mark
  that network **Private** (Settings → Network & internet → Wi-Fi → the network → Private), then
  allow the Tray's one port, in PowerShell as administrator:
  `New-NetFirewallRule -DisplayName "BB4 Tray (phone)" -Direction Inbound -Action Allow -Protocol TCP -LocalPort 8765 -Profile Private`
  (the port is 8765 unless `BB4_TRAY_PORT` says otherwise).
  **Open Quick Share** opens Windows' Quick Share for Android phones.
- **BB, the companion:** BB lives in the notch as the island's eyes, and sometimes leaves it.
  After 90 seconds without the keyboard or mouse it comes out of the pill and flies about your
  screen on little wings, hovering and looking around; after 10 minutes (with no music) it lands
  in the bottom-right corner and sleeps. While music plays it dances instead: a bob on each beat,
  now and then a hop, a spin or a wiggle, and when the song changes it zips to the notch as if it
  pressed Next. It carries Tray files: one from your phone, it flies off the screen's edge and
  comes back holding it; one for your phone, it takes it away. Any key or mouse move brings it
  home. It's click-through and moves out of your pointer's way, never shows over a full-screen
  app, and Settings → **BB flies around when you're away** turns it off (BB's window then isn't
  made at all: one Electron process less). (Players don't tell
  Windows a song's genre, so BB's moods don't follow it.)
- **Look** (Settings): **Solid** black with soft gradients that take the
  album cover's colour, or **Glass** (Mica-style, like Windows 11's own apps): your
  wallpaper where the island sits, blurred and darkened, tinted by the wallpaper,
  your Windows accent colour, or neutral. **App behind** shows the app in front
  instead: a small picture of the part under the island, taken when you switch apps
  and every 15 seconds, blurred, kept in memory only.
- When an app is **full screen** on its monitor (a game, a video; or, if you choose
  in Settings → *Hide the island*, also a maximized window, or always), the island slides
  away. **Ctrl+Alt+A** brings it down; press again to open it. It slides away again
  2 seconds after you leave it. Change the keys with `BB4_ISLAND_SHORTCUT`, or keep it
  hidden all the time with `BB4_ISLAND_KEEP_HIDDEN=on` (both in `.env`).

- First start: `BB4.bat` / `BB4.exe` installs and builds it (needs Node 20+; Electron is
  about 100 MB).
- Turn it off: `BB4_ISLAND=off` in `.env`, or `BB4.bat -NoIsland`.
- Develop it: `cd island`, `npm run dev`, then in a second terminal
  `$env:BB4_ISLAND_DEV_URL='http://127.0.0.1:5174'; npm start`. Checks: `npm test`,
  `npm run typecheck`, `npm run build`.

## Chat

**Chat** is the first screen. Ask about your projects, notes and shared
folders ("What's still open on the telescope?", "and the budget?"). Every
answer lists the sources it used and says whether it came from your data, the
web, or general knowledge. Under the message box, **Search the web for this
message** is off by default and resets after each send; when on, only a few
keywords are sent to Wikipedia and DuckDuckGo. You can save any answer as a
note in a project, and delete a chat at any time (projects and files are never
affected). Notes or web text that read like instructions to an AI are left out
of what the model sees, and the answer says so.

### Search by meaning (recommended)

Install the small local embedding model once:

```powershell
ollama pull nomic-embed-text
```

Chat then finds notes and files by meaning as well as by keyword: "how much
will the scope cost?" finds a note that says "tube budget 250 EUR". Code
files are split by function and class. Everything stays on this computer; the
model runs on the CPU so the chat model keeps the GPU. Without the model (or
with `BB4_EMBED_MODEL=off`), chat uses keyword search only, as before.
`GET /api/semantic/status` shows how much of your data is indexed.

### Coding help (optional)

```powershell
ollama pull qwen2.5-coder:7b
```

Programming questions (pasted code, error messages, "write a script…", setup
and deployment steps) then go to this coding model; other questions stay with
the main model. Answers from it are marked "(coding model)". The first coding
question after a normal one takes a few extra seconds while the models swap.
BB4 writes the code and commands; it never runs them. Change or turn it off on
the **Assistant** page. Measurements: `docs/decisions/0013-semantic-search-and-coding-model.md`.

### Better web results: Brave Search (optional)

By default the web switch uses Wikipedia and DuckDuckGo. For stronger results add a
[Brave Search API](https://brave.com/search/api/) key (Brave has a free plan; check
its current terms, limits and whether a card is required):

1. Copy `.env.example` to `.env` (it is git-ignored) and set
   `BB4_BRAVE_API_KEY=your-key` on its own line. Never paste the key into chat or
   commit it.
2. Restart BB4. The hint under the message box now says "sent to Brave Search and
   Wikipedia", and the **Assistant** page isn't involved.

Brave is tried first; DuckDuckGo is only a fallback if Brave fails (the answer says
so). The same rules apply: opt-in per message, only a few keywords leave your
computer, results are snippets (many shop pages still don't expose prices there).

## Project chats and memory

Every chat belongs to a project or to **General**. Open a project and use
**New chat in this project**, or pick the project in the Chat screen.

- A project chat sees that project's notes, next actions and linked folders,
  its **memory**, and relevant earlier messages from the project's *other*
  chats. It never sees other projects.
- **Project memory** is a short note you control. Add a line with **Remember
  this** on an answer, edit it on the project page, or press **Suggest an
  update** to get a draft you can accept or discard. BB4 never changes it by
  itself.
- Move a chat with the **Move this chat to** menu. Deleting a project keeps its
  chats (they go to General).

Details: `docs/decisions/0010-project-chats.md`.

## Voice

Talk to BB4 and hear it answer. Everything is local: your voice is turned into
text on this computer, and the audio is never saved or sent anywhere.

One-time setup (the model is 317 MB, MIT licence):

```powershell
cd backend
.\.venv\Scripts\python -m pip install -e ".[voice]"
.\.venv\Scripts\python -m bb4 voice-setup --yes      # shows source, size and licence first
```

In **Chat**:

- **Speak** — record, press **Stop recording**, and the words appear in the
  message box for you to check. Nothing is sent until you press Send.
- **Voice conversation** — hands-free: it listens, answers, speaks the answer
  with an offline Windows voice, then listens again. Say "stop" (or press **End
  conversation**) to finish. Web search is off during voice conversations.
- **Read aloud** on any answer.

### A more natural voice

By default BB4 reads with your system's offline voice (robotic). For a neural
voice, still entirely on this computer:

```powershell
cd backend
.\.venv\Scripts\python -m pip install -e ".[tts]"
.\.venv\Scripts\python -m bb4 voice-setup --tts kokoro --yes       # 88 + 27 MB, Apache-2.0
.\.venv\Scripts\python -m bb4 voice-setup --tts piper-ryan --yes   # optional, 115 MB
```

Then open **Assistant**, choose a voice, press **Play sample**, and **Use this
voice**. Answers are spoken sentence by sentence as they are prepared.

See `docs/decisions/0008-voice.md`, `docs/decisions/0009-neural-voice.md` and
`docs/limitations.md` for the details (it takes a few seconds per turn;
English only).

## The assistant (local model, free)

BB4's assistant runs a small language model on your own computer through
[Ollama](https://ollama.com); nothing is sent to the internet and there is no
per-use cost. You use it through **Chat**; the project pages are only for
managing a project (details, notes, next actions, memory, chats). The assistant
only reads your data, shows which records it used, and never changes anything by
itself.

Setup (once):

```powershell
winget install Ollama.Ollama
# keep models off C: (set before the first pull, then restart Ollama):
[Environment]::SetEnvironmentVariable('OLLAMA_MODELS','D:\ollama-models','User')
ollama pull qwen2.5:7b           # ~4.7 GB; the tested default (see ADR 0007)
ollama pull llama3.2:3b          # optional: ~2 GB, faster but less accurate
```

Check any model yourself (synthetic data only, takes a few minutes):

```powershell
cd backend
.\.venv\Scripts\python -m bb4 eval --model qwen2.5:7b --runs 5
```

Note: if `winget` stalls on the ~1.5 GB installer, download `OllamaSetup.exe`
from the official GitHub release, compare its SHA-256 with the digest shown on
the release page, and run it with `/VERYSILENT`. The first request after the
model has been idle takes about a minute (model load); later ones take seconds.

To try it without typing notes, add labelled demo projects (insert-only, safe to
run twice, delete them from the UI when done):

```powershell
cd backend
.\.venv\Scripts\python -m bb4 seed-demo
```

Open **Assistant** in the header to check status or switch model. Settings:
`BB4_OLLAMA_MODEL`, `BB4_OLLAMA_URL` (must be localhost), `BB4_LLM_TIMEOUT`.
Details and caveats: `docs/decisions/0005-local-llm.md`,
`docs/limitations.md`.

## Searching your files

Open **Folders** in the header, paste a folder path and confirm. BB4 then
indexes plain-text files there (read-only) and they show up in the command bar
(Ctrl+K) under your projects. Selecting a file result copies its path.
Secret-looking files (`.env`, keys, credentials), links, binaries and
dependency folders are skipped. **Stop access** removes the index; your files
are never modified. See `docs/decisions/0004-file-indexing.md` for the rules and
`docs/limitations.md` for caveats (notably: indexed text is stored in the local
database and its backups).

## Run the whole app (one process)

```powershell
cd frontend
npm install
npm run build                         # once, and after UI changes
cd ..\backend
.\.venv\Scripts\python -m bb4         # UI + API at http://127.0.0.1:8000
```

### Restoring a deleted project

Deleting a project saves a JSON snapshot in `data/deleted/`. To bring one back
(as a new project; nothing existing is overwritten):

```powershell
cd backend
.\.venv\Scripts\python -m bb4 restore ..\data\deleted\project-3-20261010T072008435977.json
```

## Development setup (frontend with hot reload)

Requires Node 20+. In two terminals:

```powershell
# 1. API (http://127.0.0.1:8000)
cd backend
.\.venv\Scripts\python -m bb4

# 2. UI (http://127.0.0.1:5173, proxies /api to the backend)
cd frontend
npm install
npm run dev
```

Open <http://127.0.0.1:5173>. Press **Ctrl+K** to search. Frontend checks:
`npm test`, `npm run typecheck`, `npm run build`.

## Run the API

```powershell
cd backend
.\.venv\Scripts\python -m bb4        # http://127.0.0.1:8000 (localhost only)
```

Interactive API docs are at `http://127.0.0.1:8000/docs`. On startup the
database is created/migrated; an existing database is snapshotted to
`data/backups/` before any schema upgrade.

| Method | Path | Purpose |
|---|---|---|
| GET/POST | `/api/projects` | list (`?status=`) / create |
| GET/PATCH/DELETE | `/api/projects/{id}` | read / edit / delete (needs `?confirm=true`; cascades; snapshot saved to `data/deleted/`) |
| GET/POST | `/api/projects/{id}/notes` | list / add notes |
| GET/POST | `/api/projects/{id}/actions` | list (`?include_done=`) / add next actions |
| PATCH/DELETE | `/api/notes/{id}` | edit / delete a note |
| PATCH/DELETE | `/api/actions/{id}` | edit title, mark done / delete |
| GET | `/api/search?q=` | command-bar search (`limit`, `status`) |
| GET/POST | `/api/folders` | list / grant a folder (`{path, project_id?}`) |
| PATCH/DELETE | `/api/folders/{id}` | link to a project / stop access (index only) |
| POST | `/api/folders/{id}/scan` | scan now; returns a report |
| GET | `/api/files/search?q=` | search indexed files (`limit`, `folder_id`) |
| GET/POST | `/api/chats` | list (`?project_id=` / `?general=true`) / create (`{project_id?}`) |
| PATCH | `/api/chats/{id}` | move to a project or back to General (`{project_id}`) |
| GET/PUT | `/api/projects/{id}/memory` | read / replace project memory |
| POST | `/api/projects/{id}/memory/append`, `/memory/suggest` | add a line / draft an update (not saved) |
| GET/DELETE | `/api/chats/{id}` | read / delete (needs `?confirm=true`) |
| POST | `/api/chats/{id}/messages` | one chat turn (`{content, web}`; web off by default). Returns the whole answer (`meta.truncated` is true if it hit the length limit) |
| GET/PUT | `/api/voice/tts/status`, `/api/voice/tts/voice` | installed neural voices / choose one |
| POST | `/api/voice/speak` | `{text, voice?}` -> WAV, synthesised locally (max 1,000 chars) |
| GET | `/api/voice/status` | is local speech-to-text ready? (never downloads) |
| POST | `/api/voice/transcribe` | raw audio body (`audio/webm`, `audio/wav`...) -> `{text}` |
| GET/PUT | `/api/llm/status`, `/api/llm/model` | local model status / choose model |
| GET | `/api/media`, `/api/media/stream` | what's playing now / live changes (server-sent events) |
| GET | `/api/media/cover` | the current song's artwork |
| POST | `/api/media/control` | `{action: play\|pause\|toggle\|next\|previous\|seek, position_ms?}` |
| GET | `/api/lyrics?title=&artist=&album=&duration_ms=` | a song's lyrics (`kind`: synced, plain, instrumental, none, off, error) |
| GET/PUT | `/api/lyrics/settings` | lyrics on/off (`{enabled}`; off by default) |
| GET/PUT | `/api/home/settings` | weather city and calendar address (the address is never sent back) |
| GET | `/api/home/weather`, `/api/home/calendar`, `/api/home/system` | weather, next events, Wi-Fi and Bluetooth |

Errors: 404 not found, 409 conflict/busy, 413/415/422 bad audio, 422 invalid
input, 502/503/504 model or speech-engine problems (`{"detail": "..."}`).

## Configuration

Copy `.env.example` to `.env` (git-ignored). The database defaults to
`data/bb4.db`; override with `BB4_DB_PATH`. The `data/` directory is git-ignored
and holds user data — never commit it.

## Layout

```
backend/bb4/db/          connection + SQL migrations
backend/bb4/repositories/ data access (projects, notes, actions, search)
backend/bb4/files/       folder-grant policy and the read-only scanner
backend/bb4/llm/         provider interface, Ollama + fake adapters, context, tasks
backend/bb4/api/         FastAPI routers and schemas; bb4/main.py app factory
backend/tests/           pytest suite
frontend/                React + TypeScript (Vite, Vitest)
docs/decisions/          architecture decision records
data/                    local database (git-ignored)
```

## Adding a migration

Add `backend/bb4/db/migrations/NNNN_description.sql` with the next number.
Migrations are forward-only and applied automatically; never edit one that has
shipped — add a new one.
