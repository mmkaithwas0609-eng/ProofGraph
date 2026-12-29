@echo off
REM ProofGraph backend for the rep app. Double-click, or run from Command Prompt.
REM It uses port 8001, so it can run beside the ProofGraph website (port 8000).
set PORT=8001
cd /d "%~dp0backend"

REM Stop early, with a clear message, if something already uses the port (often an old backend window).
netstat -ano | findstr /r /c:":%PORT% .*LISTENING" >nul
if not errorlevel 1 (
  echo.
  echo Port %PORT% is already in use, so the backend cannot start.
  echo Most likely an older "ProofGraph API" window for the app is still open: close it and run this again.
  echo To see which program holds the port:  netstat -ano ^| findstr :%PORT%
  echo then end it with:                       taskkill /PID ^<number in the last column^> /F
  echo.
  pause
  exit /b 1
)

if not exist venv\Scripts\python.exe (
  echo Creating Python virtual environment...
  python -m venv venv
  if errorlevel 1 (
    echo Python not found. Install Python 3.11+ from https://www.python.org/downloads/ and tick "Add python.exe to PATH".
    pause
    exit /b 1
  )
)
call venv\Scripts\activate.bat
REM Real public data loads first. If it cannot load, the synthetic 600-row set is used and the app says so.
REM To start on another set, put DATASET=demo600 (or full) in backend\.env
python -m pip install --quiet --disable-pip-version-check -r requirements.txt
echo.
echo Backend starting at http://localhost:%PORT%  (API docs: http://localhost:%PORT%/docs)
echo Phones on the same Wi-Fi reach it at this laptop's IP, port %PORT% (set that in the app's Settings).
python -m uvicorn main:app --host 0.0.0.0 --port %PORT%
pause
