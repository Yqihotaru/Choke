@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo [Choke!] node not found. Install Node.js first.
  pause
  exit /b 1
)
node scripts\dev.mjs %*
if errorlevel 1 (
  echo.
  echo [Choke!] Startup failed.
  pause
)
