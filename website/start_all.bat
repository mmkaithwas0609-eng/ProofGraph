@echo off
REM Starts backend and dashboard in two windows, then opens the browser.
start "ProofGraph API" cmd /k "%~dp0start_backend.bat"
start "ProofGraph dashboard" cmd /k "%~dp0start_frontend.bat"
echo Waiting for both servers to start...
timeout /t 25 /nobreak >nul
start http://localhost:5173
