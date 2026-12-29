@echo off
REM ProofGraph rep app: starts the backend and the app in two windows, then opens the app.
start "ProofGraph API" cmd /k "%~dp0start_backend.bat"
start "ProofGraph rep app" cmd /k "%~dp0start_app.bat"
echo Waiting for the servers to start...
timeout /t 30 /nobreak >nul
start http://localhost:5174
echo.
echo Rep app:  http://localhost:5174
echo API docs: http://localhost:8001/docs
echo.
echo For phones on the same Wi-Fi, this laptop's address is the IPv4 Address below:
ipconfig | findstr /c:"IPv4"
