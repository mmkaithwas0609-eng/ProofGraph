@echo off
REM ProofGraph dashboard (M3 frontend). Needs Node.js 20+ from https://nodejs.org
cd /d "%~dp0frontend"
if not exist node_modules (
  echo Installing frontend packages, first run only...
  call npm.cmd ci
  if errorlevel 1 (
    echo npm failed. Install Node.js 20 or newer from https://nodejs.org and try again.
    pause
    exit /b 1
  )
)
echo.
echo Dashboard starting at http://localhost:5173
call npm.cmd run dev
pause
