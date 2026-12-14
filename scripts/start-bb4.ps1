<#
  Starts BB4 Agents: BB4's backend and the island, with chat through your coding agents
  (Claude, Codex) instead of a local model. No Ollama, no browser page.
  Usually launched through BB4-Agents.exe or BB4.bat in the project root.

  First run: creates the Python environment and sets up the island if they are missing.
  Closing this window stops it, and so does Quit BB4 (the island's power options) or the tray's Quit.

  -NoBrowser   kept so older shortcuts still work; there is no browser page
  -NoIsland    don't start the island (then there is nothing to see: used for testing)
  -Port        port to serve on (default 8010, so it never clashes with BB4 itself on 8000;
               always bound to 127.0.0.1)
#>
param(
    [switch]$NoBrowser,
    [switch]$NoIsland,
    [int]$Port = 8010
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$url = "http://127.0.0.1:$Port"

function Say($msg)  { Write-Host "[BB4] $msg" }
function Warn($msg) { Write-Host "[BB4] $msg" -ForegroundColor Yellow }
function Fail($msg) { Write-Host "[BB4] $msg" -ForegroundColor Red; exit 1 }

function Test-Url($u, $seconds = 2) {
    try { Invoke-RestMethod $u -TimeoutSec $seconds | Out-Null; return $true } catch { return $false }
}

# A setting from the environment, else from .env (the backend reads .env itself; this script
# only needs a few launcher settings from it).
function Get-Setting($name) {
    $value = [Environment]::GetEnvironmentVariable($name)
    if ($value) { return $value }
    $envFile = Join-Path $root '.env'
    if (Test-Path $envFile) {
        foreach ($line in Get-Content $envFile) {
            if ($line -match "^\s*$name\s*=\s*(.*?)\s*$") { return $Matches[1].Trim('"', "'") }
        }
    }
    return $null
}

$island = -not $NoIsland -and (Get-Setting 'BB4_ISLAND') -ne 'off'

# 1. Already running? Just open it.
if (Test-Url "$url/api/health") {
    Say "BB4 Agents is already running at $url"
    exit 0
}
# Try to take the port, the only reliable test: Windows' connection list can show a program that
# just quit as still listening, and can miss one that listens on another address.
function Test-PortFree($p) {
    $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $p)
    try { $listener.Start(); return $true } catch { return $false } finally { $listener.Stop() }
}
if (-not (Test-PortFree $Port)) {
    Fail "Port $Port is used by another program. Close it, or run: BB4.bat -Port 8011"
}

# 2. Python environment (first run only)
$py = Join-Path $root 'backend\.venv\Scripts\python.exe'
if (-not (Test-Path $py)) {
    Say "First run: setting up the Python environment (a few minutes)..."
    $sysPy = Get-Command py -ErrorAction SilentlyContinue
    if ($sysPy) { & py -3 -m venv "$root\backend\.venv" }
    elseif (Get-Command python -ErrorAction SilentlyContinue) { & python -m venv "$root\backend\.venv" }
    else { Fail "Python 3.11+ was not found. Install it from python.org and run this again." }
    & $py -m pip install --quiet -e "$root\backend"
    if ($LASTEXITCODE -ne 0) { Fail "Installing the backend failed." }
}

# 3. Island (the only way in: there is no browser page)
$electron = Join-Path $root 'island\node_modules\electron\dist\electron.exe'
if ($island -and -not ((Test-Path $electron) -and (Test-Path "$root\island\dist\index.html"))) {
    if (Get-Command npm -ErrorAction SilentlyContinue) {
        Say "Setting up the island (first run only)..."
        Push-Location "$root\island"
        try {
            & npm install --no-audit --no-fund
            # npm says "up to date" without fetching Electron's program again if an earlier download failed
            if ($LASTEXITCODE -eq 0 -and -not (Test-Path $electron)) {
                Say "Downloading Electron for the island (about 100 MB)..."
                & node node_modules\electron\install.js
            }
            if ($LASTEXITCODE -eq 0) { & npm run build }
            if ($LASTEXITCODE -ne 0 -or -not (Test-Path $electron)) {
                Warn "Setting up the island failed. BB4 still works; run this again to retry."
                $island = $false
            }
        } finally { Pop-Location }
    } else {
        Warn "Node.js wasn't found, so the island can't be set up. Everything else works."
        $island = $false
    }
}

# After an update (git pull) the island's page is rebuilt when its source is newer than the build:
# Electron shows the build, never the source, so without this an update wouldn't show.
$built = "$root\island\dist\index.html"
if ($island -and (Test-Path $built) -and (Get-Command npm -ErrorAction SilentlyContinue)) {
    $builtAt = (Get-Item $built).LastWriteTimeUtc
    $sources = @(Get-ChildItem "$root\island\src" -Recurse -File -ErrorAction SilentlyContinue) +
        @(Get-ChildItem "$root\island\*" -File -Include 'index.html', 'package.json', 'package-lock.json', 'vite.config.*', 'tsconfig*.json' -ErrorAction SilentlyContinue)
    if ($sources | Where-Object { $_.LastWriteTimeUtc -gt $builtAt } | Select-Object -First 1) {
        Say "The island changed since it was last built: rebuilding it..."
        Push-Location "$root\island"
        try {
            & npm install --no-audit --no-fund
            if ($LASTEXITCODE -eq 0) { & npm run build }
            if ($LASTEXITCODE -ne 0) { Warn "Rebuilding the island failed; it shows its previous version." }
        } finally { Pop-Location }
    }
}

# The island's music view reads Windows' media controls through small Python packages.
if ($island) {
    & $py -c "import winrt.windows.media.control, winrt.windows.devices.radios, recurring_ical_events" 2>$null
    if ($LASTEXITCODE -ne 0) {
        Say "Adding what the island needs to see what's playing (first run only)..."
        & $py -m pip install --quiet -e "$root\backend[media]"
        if ($LASTEXITCODE -ne 0) { Warn "Couldn't install the media packages; the island won't show music." }
    }
}

# 4. Start BB4. No local model here: chat goes to your agents, and nothing waits for Ollama
# (its embedding search and coding model are switched off).
$env:BB4_PORT = "$Port"
$env:BB4_EMBED_MODEL = 'off'
$env:BB4_CODE_MODEL = 'off'
Say "Starting BB4 at $url  (close this window to stop)"
$server = Start-Process -FilePath $py -ArgumentList '-m', 'bb4' -WorkingDirectory "$root\backend" `
    -NoNewWindow -PassThru
$null = $server.Handle # keeps its exit code readable once it ends (Quit BB4, below)

$up = $false
for ($i = 0; $i -lt 40; $i++) {
    if ($server.HasExited) { Fail "BB4 stopped unexpectedly (see the messages above)." }
    if (Test-Url "$url/api/health" 1) { $up = $true; break }
    Start-Sleep -Milliseconds 500
}
if (-not $up) { Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue; Fail "BB4 did not start in time." }

Say "Ready: $url"
if (-not $island) { Warn "The island is off, and there is no browser page in BB4 Agents: nothing will show." }

# The island closes itself if BB4 stops, also when this window is closed without the cleanup below.
$islandProcess = $null
if ($island) {
    try {
        $islandArgs = @("`"$root\island`"", "--bb4-url=$url")
        $shortcut = Get-Setting 'BB4_ISLAND_SHORTCUT'
        if ($shortcut) { $islandArgs += "--shortcut=$shortcut" }
        $keepHidden = Get-Setting 'BB4_ISLAND_KEEP_HIDDEN'
        if ($keepHidden) { $islandArgs += "--keep-hidden=$keepHidden" }
        $islandProcess = Start-Process -FilePath $electron -ArgumentList $islandArgs -PassThru
        Say "Island started (hide it for good with BB4_ISLAND=off in .env)."
    } catch {
        Warn "The island could not start: $($_.Exception.Message) BB4 itself keeps running."
    }
}

try { Wait-Process -Id $server.Id } finally {
    if (-not $server.HasExited) { Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue }
    if ($islandProcess -and -not $islandProcess.HasExited) {
        # the island and all of its own processes (GPU, pages, audio...), not just the first one
        # (silenced inside cmd: PowerShell 5.1 would stop on taskkill's "not found" with 'Stop' above)
        try { & cmd.exe /c "taskkill /PID $($islandProcess.Id) /T /F >nul 2>&1" } catch { }
        if (-not $islandProcess.HasExited) { Stop-Process -Id $islandProcess.Id -Force -ErrorAction SilentlyContinue }
    }
}

# Quit BB4 (the island's power sheet, or the tray's Quit): BB4 ends with this code
# (backend/bb4/api/shutdown.py). It isn't a failure: BB4.bat and BB4-Agents.exe just close.
$QuitExitCode = 10
if ($server.ExitCode -eq $QuitExitCode) {
    Say "BB4 Agents was closed."
    exit $QuitExitCode
}
