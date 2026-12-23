@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>nul
if errorlevel 1 (
  echo Node.js 22.9 or newer is required. https://nodejs.org/
  pause
  exit /b 1
)
if exist "%~dp0.env" (
  node.exe --env-file=.env server.mjs --open
) else (
  node.exe server.mjs --open
)
if errorlevel 1 pause
