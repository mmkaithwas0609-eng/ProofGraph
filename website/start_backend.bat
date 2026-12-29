@echo off
REM ProofGraph backend (M4). Double-click, or run from Command Prompt.
cd /d "%~dp0backend"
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
REM Real public data loads first. If it cannot load, the synthetic 600-row set is used and the site says so.
REM To start on another set, put DATASET=demo600 (or full) in backend\.env
python -m pip install --quiet -r requirements.txt
echo.
echo Backend starting at http://localhost:8000  (API docs: http://localhost:8000/docs)
echo Other devices on the same Wi-Fi can reach it at this laptop's IP, port 8000.
python -m uvicorn main:app --host 0.0.0.0 --port 8000
pause
