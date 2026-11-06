# Installing BB4 Agents on a Mac

BB4 Agents is a small "dynamic island" at the top of the screen: what's playing, your coding
agents (Claude Code, Codex), a focus timer, a phone file tray, clipboard and notes, with BB, a
little companion who flies around when you're away. Everything runs on your Mac; nothing is sent
anywhere except what you send to Claude or Codex yourself, and Spotify's cover pictures (below).

**Status:** the Mac version is new. It was written and tested on Linux, not yet on a real Mac, so
expect rough edges. The checklist at the end says what to try and what to send back.

You need **macOS 13 (Ventura) or later**, about 1 GB of free space, and an internet connection for
the first start.

---

## 1. Get the code

The repository is private, so pick one of these:

**A. With a GitHub account (recommended: easy to update later).** Ask the owner to add you
(GitHub → the repository → Settings → Collaborators → Add people; "Read" is enough), accept the
invitation e-mail, then in Terminal:

```bash
brew install gh
```

```bash
gh auth login
```

```bash
gh repo clone zeronotzero/BB4-agents ~/BB4-Agents -- -b macos
```

Later, to update: `cd ~/BB4-Agents && git pull`.

**B. From a zip the owner sends you.** Unzip it so the folder is `~/BB4-Agents` (move the
unzipped `BB4-Agents` folder into your home folder), then clear the "downloaded from the internet"
mark macOS puts on every file in it, so nothing inside gets blocked:

```bash
xattr -dr com.apple.quarantine ~/BB4-Agents
```

(To update, get a new zip and replace the folder; your data in `~/BB4-Agents/data` is worth
keeping.)

## 2. Install Python and Node

BB4 needs Python 3.11+ and Node 20+. macOS's own Python is too old. With
[Homebrew](https://brew.sh) (follow the one-line install there first if you don't have it):

```bash
brew install python node
```

## 3. Start it

```bash
cd ~/BB4-Agents && bash scripts/start-bb4.sh
```

The first start takes a few minutes: it sets up Python's packages (`backend/.venv`), downloads
Electron (about 100 MB) and builds the island. Then you should see:

- the island at the top of the screen, centred. On a MacBook with a camera notch it grows out of
  the notch, with BB's eyes just below it;
- BB4's icon in the menu bar (top right). It has **Show the island**, **Start at login** and
  **Quit BB4 Agents**. There is no Dock icon.

Hover the island to peek, click it to open its pages, press Esc or click elsewhere to close it.
**Ctrl+C** in Terminal, **Quit BB4 Agents** in the menu bar, or **Quit BB4** in the island's ⏻
power options stops everything.

**Recommended once it works:** make a double-clickable app, so you don't need Terminal and macOS's
permission questions say "BB4 Agents" instead of "Terminal":

```bash
cd ~/BB4-Agents && bash scripts/build-mac-app.sh
```

Then double-click **BB4 Agents.app** in the `~/BB4-Agents` folder (it must stay there). Its
messages go to `~/Library/Logs/BB4 Agents/app.log`. Turn on **Start at login** in the menu bar
item if you want it every time you log in.

## 4. Permissions macOS asks for

Each one is asked once. Say **Allow / OK**, or change it later in System Settings → Privacy &
Security. After allowing Screen & System Audio Recording, quit BB4 Agents and start it again.

| When | Permission | What it's for |
|---|---|---|
| A song plays in Spotify or Music | **Automation → Spotify / Music** | showing the song and its controls |
| You press Restart or Shut down in the island | **Automation → System Events** | those two buttons |
| At the first start | **Screen & System Audio Recording** | the six bars that dance to the sound (only measured, never recorded) |
| You use voice on the Chat page | **Microphone** | dictation and voice chat |
| You turn on the phone Tray | the **firewall** (only if it's on) asks about Python | your phone reaching the Mac |

Saying no is fine: that part just doesn't work (for the bars, the clock shows instead).

## 5. The agents (optional)

The island's Chat and Agents tabs use your own coding agents, signed in with your own accounts:

- **Claude Code:** install it ([claude.com/claude-code](https://claude.com/claude-code)), then
  run `claude` once in Terminal and type `/login`.
- **Codex:** install the Codex app or `codex` command-line tool and sign in there.

What you type in the island's Chat goes to that company, as if you typed it in their app.

## 6. What doesn't work on a Mac

- **Music:** only **Spotify** and Apple's **Music** app can be read; YouTube in a browser, VLC
  and others don't show (macOS doesn't let apps read them). Spotify's cover picture is loaded from
  Spotify's own image server, like the Spotify app does; add `BB4_SPOTIFY_COVERS=off` to a `.env`
  file in the folder to stop that.
- **No Hibernate** button (Macs decide that themselves).
- The Wi-Fi network's **name** may show as "Wi-Fi connected" (macOS hides it from apps without
  Location access).
- **Quick Share** is replaced by **AirDrop** in the Tray.
- If the dancing bars never appear after allowing the permission, this macOS/Electron can't give
  the island the Mac's sound. The README's "macOS" section explains the BlackHole alternative.

## 7. Try this, and tell the owner what happened

1. The island sits at the top centre; on a notched MacBook it grows out of the notch and the eyes
   aren't hidden by the camera. BB4's icon is in the menu bar.
2. Play a song in Spotify, then in Music: the song, cover and play/skip/seek work.
3. The bars move with the music (after the Screen & System Audio Recording permission).
4. Open the island, click the Chat box and type: the letters appear.
5. Put a video in full screen: the island slides away; **Control+Option+A** brings it back.
6. Don't touch the Mac for 90 seconds: BB flies out of the island.
7. Home page: Wi-Fi, Bluetooth and battery look right.
8. The ⏻ button shows Sleep, Restart and Shut down (and Quit BB4 under them); try Sleep.
9. Tray: **Connect your phone**, scan the QR code with the phone (same Wi-Fi): the phone opens a
   page to send files to the Mac. **Open AirDrop** opens the AirDrop window.
10. Menu bar → **Quit BB4 Agents** closes everything.

If something is wrong, send these two files (they hold no personal data beyond what BB4 logged):

- `~/Library/Application Support/bb4-agents-island/island.log`
- `~/Library/Logs/BB4 Agents/app.log` (only if you used the app)

and what you saw in Terminal. In Finder, press **Shift+Command+G** and paste a path to open it.

## 8. Removing it

Quit BB4 Agents, turn off Start at login first if you turned it on, then delete:

- the `~/BB4-Agents` folder (your BB4 data is in its `data` folder),
- `~/Library/Application Support/bb4-agents-island`, `~/Library/Application Support/BB4` and
  `~/Library/Application Support/BB4 Agents`,
- `~/Library/Logs/BB4 Agents`,
- `~/Library/LaunchAgents/com.bb4.agents.plist` (only there if Start at login was on).
