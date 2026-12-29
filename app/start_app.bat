@echo off
REM ProofGraph rep app (app\). Opens on the laptop and on phones on the same Wi-Fi.
cd /d "%~dp0app"
if not exist node_modules (
  echo Installing app packages, first run only...
  call npm.cmd ci
  if errorlevel 1 (
    echo npm failed. Install Node.js 22 or newer from https://nodejs.org and try again.
    pause
    exit /b 1
  )
)
echo.
echo Rep app starting at http://localhost:5174
echo On a phone on the same Wi-Fi, open the "Network:" address shown below,
echo then in the app's Settings set the server to the same IP with port 8001.
call npm.cmd run dev -- --host
pause
