<#
  Builds the Windows installer: island\release\BB4 Agents Setup <version>.exe

  The installer has everything inside (the island, BB4's backend frozen into bb4-server.exe,
  and the voice and speech models), so the PC it is installed on needs no Python, Node or
  scripts. Chat still needs a coding agent signed in there (Claude Code or the Codex app).

  Needs, on the PC that builds it: backend\.venv (BB4.bat makes it), Node, and the voice models
  (data\models, or the folders BB4_VOICE_MODEL_DIR / BB4_TTS_MODEL_DIR in .env point at;
  download them with `python -m bb4 voice-setup`, see the README).
#>
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$py = Join-Path $root 'backend\.venv\Scripts\python.exe'
$pack = Join-Path $root 'backend\packaging'

function Say($msg) { Write-Host "[build] $msg" }
function Fail($msg) { Write-Host "[build] $msg" -ForegroundColor Red; exit 1 }
function Setting($name, $default) {
    $value = [Environment]::GetEnvironmentVariable($name)
    $envFile = Join-Path $root '.env'
    if (-not $value -and (Test-Path $envFile)) {
        foreach ($line in Get-Content $envFile) {
            if ($line -match "^\s*$name\s*=\s*(.*?)\s*$") { $value = $Matches[1].Trim('"', "'") }
        }
    }
    if ($value) { return $value } else { return $default }
}

if (-not (Test-Path $py)) { Fail "backend\.venv is missing: run BB4.bat once first." }

Say "Backend packages (voice, speech, music) and PyInstaller..."
& $py -m pip install --quiet -e "$root\backend[media,voice,tts]" pyinstaller
if ($LASTEXITCODE -ne 0) { Fail "Installing the backend packages failed." }

Say "Freezing the backend into bb4-server.exe..."
Push-Location $pack
try {
    & $py -m PyInstaller --noconfirm --clean --log-level WARN bb4-server.spec
    if ($LASTEXITCODE -ne 0) { Fail "PyInstaller failed." }
} finally { Pop-Location }

Say "Copying the voice and speech models..."
$models = Join-Path $pack 'dist\models'
if (Test-Path $models) { Remove-Item -Recurse -Force $models }
foreach ($kind in @(@('whisper', 'BB4_VOICE_MODEL_DIR'), @('tts', 'BB4_TTS_MODEL_DIR'))) {
    $from = Setting $kind[1] (Join-Path $root "data\models\$($kind[0])")
    if (-not (Test-Path $from)) { Fail "No $($kind[0]) models at $from (see the README's Voice section)." }
    Copy-Item -Recurse $from (Join-Path $models $kind[0])
}

Say "Building the island and the installer..."
Push-Location (Join-Path $root 'island')
try {
    & npm install --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { Fail "npm install failed." }
    & npm run build
    if ($LASTEXITCODE -ne 0) { Fail "Building the island failed." }
    & npm run dist
    if ($LASTEXITCODE -ne 0) { Fail "electron-builder failed." }
} finally { Pop-Location }

$setup = Get-ChildItem (Join-Path $root 'island\release') -Filter '*Setup*.exe' | Sort-Object LastWriteTime | Select-Object -Last 1
Say "Done: $($setup.FullName) ($([math]::Round($setup.Length / 1MB)) MB)"
