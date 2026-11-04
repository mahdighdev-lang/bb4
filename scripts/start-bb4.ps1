<#
  Starts BB4 (API + web UI) and opens it in your browser.
  Usually launched through BB4.bat in the project root.

  First run: creates the Python environment and builds the UI if they are
  missing. Also starts Ollama (the local model server) if it is installed but
  not running. Closing this window stops BB4.

  -NoBrowser   don't open the browser (used for testing)
  -NoIsland    don't start the island (the bar at the top of the screen);
               BB4_ISLAND=off in the environment or in .env does the same
  -Port        port to serve on (default 8000; always bound to 127.0.0.1)
#>
param(
    [switch]$NoBrowser,
    [switch]$NoIsland,
    [int]$Port = 8000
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
    Say "BB4 is already running at $url"
    if (-not $NoBrowser -and -not $island) { Start-Process $url }
    exit 0
}
# Try to take the port, the only reliable test: Windows' connection list can show a program that
# just quit as still listening, and can miss one that listens on another address.
function Test-PortFree($p) {
    $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $p)
    try { $listener.Start(); return $true } catch { return $false } finally { $listener.Stop() }
}
if (-not (Test-PortFree $Port)) {
    Fail "Port $Port is used by another program. Close it, or run: BB4.bat -Port 8001"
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

# 3. Web UI (first run, or if it was removed)
if (-not (Test-Path "$root\frontend\dist\index.html")) {
    if (Get-Command npm -ErrorAction SilentlyContinue) {
        Say "Building the web UI (first run only)..."
        Push-Location "$root\frontend"
        try {
            & npm install --no-audit --no-fund
            if ($LASTEXITCODE -ne 0) { Fail "npm install failed." }
            & npm run build
            if ($LASTEXITCODE -ne 0) { Fail "Building the UI failed." }
        } finally { Pop-Location }
    } else {
        Fail "The web UI isn't built and Node.js wasn't found. Install Node 20+ from nodejs.org and run this again."
    }
}

# 3b. Island (optional: BB4 works without it)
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

# The island's music view reads Windows' media controls through small Python packages.
if ($island) {
    & $py -c "import winrt.windows.media.control, winrt.windows.devices.radios, recurring_ical_events" 2>$null
    if ($LASTEXITCODE -ne 0) {
        Say "Adding what the island needs to see what's playing (first run only)..."
        & $py -m pip install --quiet -e "$root\backend[media]"
        if ($LASTEXITCODE -ne 0) { Warn "Couldn't install the media packages; the island won't show music." }
    }
}

# 4. Local model server (optional: BB4 works without it, minus the assistant)
if ($env:BB4_SKIP_OLLAMA) {
    Say "Skipping the Ollama check (BB4_SKIP_OLLAMA is set)."
} elseif (Test-Url "http://127.0.0.1:11434/api/version") {
    Say "Ollama is running."
} else {
    $ollamaApp = Join-Path $env:LOCALAPPDATA 'Programs\Ollama\ollama app.exe'
    if (Test-Path $ollamaApp) {
        Say "Starting Ollama (the local model server)..."
        Start-Process $ollamaApp -WindowStyle Hidden
        $ready = $false
        for ($i = 0; $i -lt 25; $i++) {
            if (Test-Url "http://127.0.0.1:11434/api/version" 1) { $ready = $true; break }
            Start-Sleep 1
        }
        if ($ready) { Say "Ollama is ready." }
        else { Warn "Ollama didn't start in time. BB4 will still work; the assistant won't until it's running." }
    } else {
        Warn "Ollama isn't installed, so the assistant is unavailable. Everything else works."
    }
}

# 5. Start BB4
$env:BB4_PORT = "$Port"
Say "Starting BB4 at $url  (close this window to stop)"
$server = Start-Process -FilePath $py -ArgumentList '-m', 'bb4' -WorkingDirectory "$root\backend" `
    -NoNewWindow -PassThru

$up = $false
for ($i = 0; $i -lt 40; $i++) {
    if ($server.HasExited) { Fail "BB4 stopped unexpectedly (see the messages above)." }
    if (Test-Url "$url/api/health" 1) { $up = $true; break }
    Start-Sleep -Milliseconds 500
}
if (-not $up) { Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue; Fail "BB4 did not start in time." }

Say "Ready: $url"
# With the island, BB4 lives at the top of the screen; the browser page opens from there (its
# globe button) or from the tray. Without the island, the browser is the way in.
if (-not $NoBrowser -and -not $island) { Start-Process $url }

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
        Stop-Process -Id $islandProcess.Id -Force -ErrorAction SilentlyContinue
    }
}
