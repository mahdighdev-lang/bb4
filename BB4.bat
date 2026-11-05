@echo off
rem Double-click to start BB4. Close this window to stop it.
title BB4
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-bb4.ps1" %*
rem 10: closed on purpose (Quit BB4 in the island's power options), not a failure
if "%errorlevel%"=="10" exit /b 0
if errorlevel 1 (
  echo.
  echo BB4 could not start. See the message above.
  pause
)
