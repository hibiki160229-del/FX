@echo off
setlocal EnableExtensions
cd /d "%~dp0"

if not exist "bridge.py" (
  echo bridge.py was not found in this folder.
  pause
  exit /b 1
)

if not exist "config.env" (
  echo Missing config.env. Copy config.example.env to config.env and fill the local values.
  echo Do not paste secrets into chat. This file does not print or ask for secrets.
  pause
  exit /b 1
)

if not exist ".venv\Scripts\python.exe" (
  echo Creating local .venv and installing requirements...
  where py >nul 2>&1
  if not errorlevel 1 (
    py -3 -m venv .venv
  ) else (
    python -m venv .venv
  )
  if not exist ".venv\Scripts\python.exe" (
    echo Could not create .venv\Scripts\python.exe. Install Python 3.10+ and double-click this file again.
    pause
    exit /b 1
  )
  ".venv\Scripts\python.exe" -m pip install -r requirements.txt
  if errorlevel 1 (
    echo Failed to install requirements from requirements.txt.
    pause
    exit /b 1
  )
)

echo Starting MT5 bridge. Local secrets stay in config.env and are not printed.
".venv\Scripts\python.exe" bridge.py
set "RC=%ERRORLEVEL%"
if not "%RC%"=="0" (
  echo Bridge exited with code %RC%.
  pause
)
exit /b %RC%
