@echo off
REM A2 - build the ProofGraph Android APK on Windows. Double-click it, or run from app\:  scripts\build_apk.bat
REM Needs: Node.js 22 or newer, and Android Studio (opened once, so it downloads the Android SDK).
REM Result: app\ProofGraph-debug.apk
setlocal
cd /d "%~dp0.."
echo.
echo === ProofGraph APK builder ===

where node >nul 2>&1
if errorlevel 1 goto :no_node
for /f "tokens=1 delims=." %%v in ('node -p "process.versions.node"') do set NODEMAJOR=%%v
if %NODEMAJOR% LSS 22 goto :old_node

REM Use the Java that comes with Android Studio (Capacitor 8 needs Java 21).
if exist "C:\Program Files\Android\Android Studio\jbr\bin\java.exe" set "JAVA_HOME=C:\Program Files\Android\Android Studio\jbr"
if not defined JAVA_HOME goto :no_java
if not defined ANDROID_HOME if exist "%LOCALAPPDATA%\Android\Sdk" set "ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk"
if not defined ANDROID_HOME goto :no_sdk
echo Node %NODEMAJOR%  ^|  Java: %JAVA_HOME%  ^|  SDK: %ANDROID_HOME%

echo.
echo [1/5] Installing packages...
call npm install --no-audit --no-fund
if errorlevel 1 goto :failed
echo [2/5] Building the app...
call npm run build
if errorlevel 1 goto :failed
echo [3/5] Preparing the Android project...
if not exist android (
  call npx cap add android
  if errorlevel 1 goto :failed
)
call npx cap sync android
if errorlevel 1 goto :failed
node scripts\patch-android.mjs
if errorlevel 1 goto :failed
echo sdk.dir=%ANDROID_HOME:\=\\%> android\local.properties

echo [4/5] Building the APK (the first time downloads Gradle, about 5-10 minutes)...
pushd android
call gradlew.bat assembleDebug
if errorlevel 1 (
  popd
  goto :failed
)
popd

echo [5/5] Copying the APK...
copy /y android\app\build\outputs\apk\debug\app-debug.apk ProofGraph-debug.apk >nul
echo.
echo DONE: %cd%\ProofGraph-debug.apk
echo Send it to the phone, tap it, and allow "Install unknown apps".
goto :end

:no_node
echo Node.js was not found. Install the LTS version from https://nodejs.org and open a new window.
goto :end_fail
:old_node
echo Node %NODEMAJOR% found, but Capacitor 8 needs Node 22 or newer. Install the LTS version from https://nodejs.org
goto :end_fail
:no_java
echo Java was not found. Install Android Studio from https://developer.android.com/studio and open it once.
goto :end_fail
:no_sdk
echo The Android SDK was not found. Open Android Studio once and let it finish "Setup Wizard" downloads.
goto :end_fail
:failed
echo.
echo The build stopped. Scroll up for the first red error line. See docs\ANDROID_APK.md, "If it fails".
:end_fail
endlocal
exit /b 1
:end
endlocal
exit /b 0
