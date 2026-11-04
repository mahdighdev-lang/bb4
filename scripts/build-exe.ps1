<#
  Builds BB4.exe (a small tray launcher with the BB4 icon) into the project root.

  Uses the C# compiler that ships with Windows (.NET Framework 4); nothing is
  downloaded. The exe must stay in the BB4 project folder: it starts
  scripts\start-bb4.ps1 and shows a tray icon (Open BB4 / Quit BB4).

  To change the icon, replace assets\bb4.ico and run this again.
#>
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) { throw "The Windows C# compiler was not found at $csc" }

$out = Join-Path $root 'BB4-Agents.exe'
& $csc /nologo /target:winexe /optimize+ "/out:$out" "/win32icon:$root\assets\bb4.ico" `
    /reference:System.Windows.Forms.dll /reference:System.Drawing.dll `
    "$root\launcher\BB4Launcher.cs"
if ($LASTEXITCODE -ne 0) { throw "Compiling the launcher failed." }
"Built $out"
