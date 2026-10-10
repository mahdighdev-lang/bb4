@echo off
rem Double-click to start BB4. Close this window to stop it.
title BB4
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-bb4.ps1" %*
if errorlevel 1 (
  echo.
  echo BB4 could not start. See the message above.
  pause
)
