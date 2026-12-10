#!/bin/bash
# Builds "BB4 Agents.app" in the BB4 Agents folder: a small double-clickable launcher with the BB4
# icon that runs scripts/start-bb4.sh (the Mac's counterpart of scripts/build-exe.ps1). It holds no
# BB4 code of its own and must stay in this folder. Made on your Mac, so it carries no quarantine
# flag and Gatekeeper doesn't stop it; it is signed ad hoc only.
#
# Why use it: macOS asks for permissions (Automation for Spotify/Music, Screen & System Audio
# Recording for the equalizer, Microphone for voice) on behalf of the app that started BB4. Started
# from this app, the prompts say "BB4 Agents" instead of "Terminal".
set -eu
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP="$ROOT/BB4 Agents.app"
[ "$(uname -s)" = "Darwin" ] || { echo "[BB4] This builds a macOS app; run it on a Mac." >&2; exit 1; }

rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"

cat > "$APP/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>BB4 Agents</string>
  <key>CFBundleDisplayName</key><string>BB4 Agents</string>
  <key>CFBundleIdentifier</key><string>com.bb4.agents.launcher</string>
  <key>CFBundleExecutable</key><string>BB4 Agents</string>
  <key>CFBundleIconFile</key><string>bb4</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>0.1.0</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>LSUIElement</key><true/>
  <key>NSMicrophoneUsageDescription</key><string>BB4 Agents listens to your voice for the Chat page, only while you talk to it.</string>
  <key>NSAppleEventsUsageDescription</key><string>BB4 Agents reads and controls what plays in Spotify and Music, and restarts or shuts down the Mac when you choose that.</string>
</dict>
</plist>
PLIST

# The launcher: finds this folder from where the app is, and runs the start script through your
# login shell (so Homebrew's python and node are found). Its messages go to a log.
cat > "$APP/Contents/MacOS/BB4 Agents" <<'LAUNCHER'
#!/bin/bash
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
LOGS="$HOME/Library/Logs/BB4 Agents"
mkdir -p "$LOGS"
# (its own arguments aren't passed on: older macOS adds a -psn_ one the script would refuse)
exec /bin/zsh -lc 'exec /bin/bash "$0" "$@"' "$ROOT/scripts/start-bb4.sh" --background >> "$LOGS/app.log" 2>&1
LAUNCHER
chmod +x "$APP/Contents/MacOS/BB4 Agents"

# The icon, from assets/bb4-512.png (sips and iconutil come with macOS)
if command -v iconutil >/dev/null 2>&1; then
  set_dir="$(mktemp -d)/bb4.iconset"
  mkdir -p "$set_dir"
  for size in 16 32 128 256 512; do
    sips -z "$size" "$size" "$ROOT/assets/bb4-512.png" --out "$set_dir/icon_${size}x${size}.png" >/dev/null
    double=$((size * 2)); [ "$double" -gt 512 ] && double=512
    sips -z "$double" "$double" "$ROOT/assets/bb4-512.png" --out "$set_dir/icon_${size}x${size}@2x.png" >/dev/null
  done
  iconutil -c icns "$set_dir" -o "$APP/Contents/Resources/bb4.icns" || echo "[BB4] No icon (iconutil failed); the app works anyway."
fi

codesign --force --sign - "$APP" 2>/dev/null || echo "[BB4] Couldn't sign the app ad hoc; it still opens, as it was made on this Mac."
echo "[BB4] Built: $APP"
echo "[BB4] Double-click it to start BB4 Agents (messages: ~/Library/Logs/BB4 Agents/app.log)."
