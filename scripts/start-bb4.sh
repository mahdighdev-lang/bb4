#!/bin/bash
# Starts BB4 Agents on macOS (and Linux): BB4's backend and the island, with chat through your
# coding agents. The Mac's counterpart of scripts/start-bb4.ps1; run it from Terminal, from
# "BB4 Agents.app" (scripts/build-mac-app.sh) or at login (the island's Settings → Start at login).
#
# First run: creates the Python environment (backend/.venv) and sets up the island (npm) if they
# are missing. Needs Python 3.11+ and Node 20+ (e.g. brew install python node).
# Stopping: Ctrl+C here, or "Quit BB4 Agents" in the island's menu-bar item: both stop the
# backend and the island together.
#
#   --no-island   don't start the island (then there is nothing to see: used for testing)
#   --port N      port to serve on (default 8010; always bound to 127.0.0.1)
#   --background  started at login or from the app: same, with fewer words
#
# Settings come from the environment or .env, as on Windows: BB4_ISLAND=off,
# BB4_ISLAND_SHORTCUT, BB4_ISLAND_KEEP_HIDDEN, and on a Mac BB4_ISLAND_NOTCH (around|under|off),
# BB4_ISLAND_AUDIO_DEVICE (e.g. BlackHole), BB4_ISLAND_EQUALIZER=off.
set -u

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT" || exit 1

PORT=8010
ISLAND=1
QUIET=0
while [ $# -gt 0 ]; do
  case "$1" in
    --no-island) ISLAND=0 ;;
    --background) QUIET=1 ;;
    --port) shift; PORT="${1:-}" ;;
    --port=*) PORT="${1#--port=}" ;;
    -h|--help) sed -n '2,20p' "$0"; exit 0 ;;
    *) echo "[BB4] Unknown option: $1 (see --help)" >&2; exit 2 ;;
  esac
  shift
done
case "$PORT" in ''|*[!0-9]*) echo "[BB4] --port needs a number" >&2; exit 2 ;; esac
URL="http://127.0.0.1:$PORT"

say()  { echo "[BB4] $*"; }
warn() { echo "[BB4] $*" >&2; }
fail() { echo "[BB4] $*" >&2; exit 1; }

# A login item or an app gets only the system's PATH: add Homebrew's and your own tool folders, so
# python3, node, npm, claude and codex are found as in Terminal.
for dir in /opt/homebrew/bin /usr/local/bin "$HOME/.local/bin"; do
  case ":$PATH:" in *":$dir:"*) ;; *) [ -d "$dir" ] && PATH="$PATH:$dir" ;; esac
done
export PATH

# A setting from the environment, else from .env (the backend reads .env itself).
setting() {
  local value="${!1:-}"
  if [ -z "$value" ] && [ -f "$ROOT/.env" ]; then
    value="$(sed -n "s/^[[:space:]]*$1[[:space:]]*=[[:space:]]*//p" "$ROOT/.env" | tail -n 1 | sed "s/[[:space:]]*\$//; s/^[\"']//; s/[\"']\$//")"
  fi
  printf '%s' "$value"
}

is_up() {
  if command -v curl >/dev/null 2>&1; then
    curl -fsS --max-time "${2:-2}" --noproxy '*' "$1" >/dev/null 2>&1
  else
    "${SYS_PY:-python3}" -c "import sys, urllib.request; urllib.request.urlopen(sys.argv[1], timeout=float(sys.argv[2]))" "$1" "${2:-2}" >/dev/null 2>&1
  fi
}

[ "$(setting BB4_ISLAND)" = "off" ] && ISLAND=0

# 1. Already running?
if is_up "$URL/api/health"; then
  say "BB4 Agents is already running at $URL"
  exit 0
fi

# Python 3.11+ (macOS's own /usr/bin/python3 is older: Homebrew's or python.org's is used)
find_python() {
  local c
  for c in python3.13 python3.12 python3.11 python3 /opt/homebrew/bin/python3 /usr/local/bin/python3 \
           /Library/Frameworks/Python.framework/Versions/Current/bin/python3; do
    if command -v "$c" >/dev/null 2>&1 && "$c" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 11) else 1)' 2>/dev/null; then
      command -v "$c"
      return 0
    fi
  done
  return 1
}

PY="$ROOT/backend/.venv/bin/python"
SYS_PY="$(find_python || true)"

# The port must be free: try to take it, the only reliable test.
port_free() {
  local py="${SYS_PY:-}"
  [ -x "$PY" ] && py="$PY"
  [ -z "$py" ] && return 0
  "$py" -c "import socket, sys; s = socket.socket(); s.bind(('127.0.0.1', int(sys.argv[1]))); s.close()" "$1" 2>/dev/null
}
port_free "$PORT" || fail "Port $PORT is used by another program. Close it, or run: scripts/start-bb4.sh --port 8011"

# 2. Python environment (first run only)
if [ ! -x "$PY" ]; then
  [ -n "$SYS_PY" ] || fail "Python 3.11+ was not found. Install it (brew install python, or python.org) and run this again."
  say "First run: setting up the Python environment (a few minutes)..."
  "$SYS_PY" -m venv "$ROOT/backend/.venv" || fail "Couldn't create backend/.venv."
  "$PY" -m pip install --quiet --upgrade pip >/dev/null 2>&1
  "$PY" -m pip install --quiet -e "$ROOT/backend" || { rm -rf "$ROOT/backend/.venv"; fail "Installing the backend failed."; }
fi

# 3. The island (the only way in: there is no browser page)
# BB4_ELECTRON: another Electron (or, in tests, a stand-in for the island)
electron_path() {
  if [ -n "${BB4_ELECTRON:-}" ]; then printf '%s' "$BB4_ELECTRON"; return; fi
  (cd "$ROOT/island" && node -p "require('electron')" 2>/dev/null)
}
ELECTRON=""
if [ "$ISLAND" = 1 ]; then
  ELECTRON="$(electron_path || true)"
  if [ -z "$ELECTRON" ] || [ ! -x "$ELECTRON" ] || [ ! -f "$ROOT/island/dist/index.html" ]; then
    if command -v npm >/dev/null 2>&1; then
      say "Setting up the island (first run only)..."
      (
        cd "$ROOT/island" || exit 1
        npm install --no-audit --no-fund || exit 1
        # npm says "up to date" without fetching Electron again if an earlier download failed
        if [ ! -x "$(node -p "require('electron')" 2>/dev/null)" ]; then
          say "Downloading Electron for the island (about 100 MB)..."
          node node_modules/electron/install.js || exit 1
        fi
        npm run build
      )
      ELECTRON="$(electron_path || true)"
      if [ -z "$ELECTRON" ] || [ ! -x "$ELECTRON" ] || [ ! -f "$ROOT/island/dist/index.html" ]; then
        warn "Setting up the island failed. BB4 still works; run this again to retry."
        ISLAND=0
      fi
    else
      warn "Node.js wasn't found (brew install node), so the island can't be set up."
      ISLAND=0
    fi
  fi
fi

# After an update (git pull) the island's page is rebuilt when its source is newer than the build:
# Electron shows the build, never the source, so without this an update wouldn't show.
BUILT="$ROOT/island/dist/index.html"
if [ "$ISLAND" = 1 ] && [ -f "$BUILT" ] && command -v npm >/dev/null 2>&1; then
  if [ -n "$(cd "$ROOT/island" && find src index.html package.json package-lock.json vite.config.* tsconfig*.json \
      -type f -newer "$BUILT" 2>/dev/null | head -1)" ]; then
    say "The island changed since it was last built: rebuilding it..."
    (cd "$ROOT/island" && npm install --no-audit --no-fund && npm run build) \
      || warn "Rebuilding the island failed; it shows its previous version."
  fi
fi

# The calendar on the island's Home page (Windows also gets its media packages from this extra;
# on a Mac, what's playing needs nothing extra: it asks Spotify and Music through osascript).
if [ "$ISLAND" = 1 ] && ! "$PY" -c "import recurring_ical_events" 2>/dev/null; then
  say "Adding what the island's calendar needs (first run only)..."
  "$PY" -m pip install --quiet -e "$ROOT/backend[media]" || warn "Couldn't install the calendar packages; the calendar stays off."
fi

# On a Mac, note where this folder is, for the packaged app (island/electron/standalone.cjs).
if [ "$(uname -s)" = "Darwin" ]; then
  mkdir -p "$HOME/Library/Application Support/BB4 Agents" 2>/dev/null &&
    printf '%s' "$ROOT" > "$HOME/Library/Application Support/BB4 Agents/root" 2>/dev/null
fi

# 4. Start BB4. No local model here: chat goes to your agents.
export BB4_PORT="$PORT" BB4_EMBED_MODEL=off BB4_CODE_MODEL=off
SERVER=""
ISLAND_PID=""
stop_all() {
  trap - EXIT INT TERM HUP
  local pid
  for pid in $ISLAND_PID $SERVER; do
    kill "$pid" 2>/dev/null
  done
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    pid=""
    for p in $ISLAND_PID $SERVER; do kill -0 "$p" 2>/dev/null && pid="$p"; done
    [ -z "$pid" ] && break
    sleep 0.5
  done
  for pid in $ISLAND_PID $SERVER; do kill -9 "$pid" 2>/dev/null; done
}
trap 'stop_all; exit 0' INT TERM HUP
trap stop_all EXIT

[ "$QUIET" = 1 ] || say "Starting BB4 at $URL  (Ctrl+C to stop)"
(cd "$ROOT/backend" && exec "$PY" -m bb4) &
SERVER=$!

up=0
for _ in $(seq 1 60); do
  kill -0 "$SERVER" 2>/dev/null || fail "BB4 stopped unexpectedly (see the messages above)."
  if is_up "$URL/api/health" 1; then up=1; break; fi
  sleep 0.5
done
[ "$up" = 1 ] || fail "BB4 did not start in time."
say "Ready: $URL"

if [ "$ISLAND" = 1 ]; then
  args=("$ROOT/island" "--bb4-url=$URL")
  for pair in shortcut:BB4_ISLAND_SHORTCUT keep-hidden:BB4_ISLAND_KEEP_HIDDEN audio-device:BB4_ISLAND_AUDIO_DEVICE \
              equalizer:BB4_ISLAND_EQUALIZER notch:BB4_ISLAND_NOTCH notch-width:BB4_ISLAND_NOTCH_WIDTH; do
    value="$(setting "${pair#*:}")"
    [ -n "$value" ] && args+=("--${pair%%:*}=$value")
  done
  "$ELECTRON" "${args[@]}" &
  ISLAND_PID=$!
  say "Island started (BB4_ISLAND=off in .env keeps it off). Quit from its menu-bar item."
else
  warn "The island is off, and there is no browser page in BB4 Agents: nothing will show."
fi

# Run until the backend stops or the island is quit (menu bar: Quit BB4 Agents), then stop both.
while kill -0 "$SERVER" 2>/dev/null; do
  if [ -n "$ISLAND_PID" ] && ! kill -0 "$ISLAND_PID" 2>/dev/null; then
    say "The island was closed: stopping BB4."
    break
  fi
  sleep 1
done
# Quit BB4 (the island's power options or its menu-bar item): BB4 ends with code 10
# (backend/bb4/api/shutdown.py); the EXIT trap closes the island if it is still there.
if ! kill -0 "$SERVER" 2>/dev/null; then
  wait "$SERVER" 2>/dev/null
  [ "$?" = 10 ] && say "BB4 Agents was closed."
fi
exit 0
