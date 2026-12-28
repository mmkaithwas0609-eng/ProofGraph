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
REM The finale demo uses the 600-row set. To use another one, put DATASET=full in backend\.env
if not defined DATASET if not exist .env set DATASET=demo600
python -m pip install --quiet -r requirements.txt
echo.
echo Backend starting at http://localhost:8000  (API docs: http://localhost:8000/docs)
python -m uvicorn main:app --port 8000
pause
