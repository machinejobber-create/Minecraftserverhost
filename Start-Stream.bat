@echo off
rem Tree Host stream: one click before going live.
rem   1. Brings the code up to date (only on main, and only when that's a clean fast-forward)
rem   2. Stops the old local overlay server if it's still running: the overlays now come from the hosted site
rem   3. Opens the overlay control page on the hosted site (segments, the look, the countdown, the challenge)
rem   4. Starts OBS
rem   5. Points OBS's overlays at the hosted site and makes the stream network friendly
rem      (dynamic bitrate, auto reconnect, 2500k video and 160k audio: tools\stream-deck\network-friendly.js)
rem Nothing is hosted on this PC. The stream's set is the first word: Start-Stream.bat plugin (or minecraft, devlog, chat)
rem Overlays: https://demo.treehost.online/overlay/index.html   Control: https://demo.treehost.online/overlay/control.html?set=plugin
rem (Only the owner can open it: sign in to demo.treehost.online in your browser with the owner account.)
setlocal
set "SET=%~1"
if "%SET%"=="" set "SET=plugin"
cd /d "%~dp0"
title Tree Host stream
where node >nul 2>nul || set "PATH=%ProgramFiles%\nodejs;%PATH%"
set "SITE=https://demo.treehost.online"

echo.
echo  [1/5] Updating Tree Host...
for /f "delims=" %%b in ('git rev-parse --abbrev-ref HEAD 2^>nul') do set "BRANCH=%%b"
if /i "%BRANCH%"=="main" (
  git -c http.lowSpeedLimit=1000 -c http.lowSpeedTime=15 fetch -q origin
  git merge -q --ff-only origin/main && echo        Up to date with main. || echo        Couldn't update automatically: your copy has its own changes. Carrying on with it.
) else (
  echo        You're on the branch "%BRANCH%", not main, so the code wasn't updated.
)

echo  [2/5] Checking the hosted overlays...
powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -match 'stream-overlays[\\/]serve\.js' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"
powershell -NoProfile -Command "try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 10 '%SITE%/api/overlay' | Out-Null; exit 0 } catch { exit 1 }" && echo        The overlays are up on %SITE%. || echo        %SITE% didn't answer. Check your internet, or the site's status page.
if not exist "promo\stream-music\site-token.txt" (
  echo        Note: the music card needs a token: see promo\stream-music\site-token.txt in the stream guide.
)

echo  [3/5] Opening the control page...
start "" "%SITE%/overlay/control.html?set=%SET%"

echo  [4/5] Starting OBS...
rem OBS runs at high priority: when a game (Minecraft) takes the whole PC, the stream still gets its frames.
tasklist /fi "imagename eq obs64.exe" | find /i "obs64.exe" >nul && (
  echo        OBS is already open.
  powershell -NoProfile -Command "Get-Process obs64 | ForEach-Object { $_.PriorityClass = 'High' }" >nul 2>nul
) || (
  if exist "%ProgramFiles%\obs-studio\bin\64bit\obs64.exe" (
    start "" /high /d "%ProgramFiles%\obs-studio\bin\64bit" obs64.exe
  ) else (
    echo        OBS isn't where it's usually installed. Open it yourself.
  )
)

echo  [5/5] Hosted overlays and network settings in OBS...
rem Waits for OBS to open, points every overlay at the hosted site with your key (and reloads them), then turns on
rem dynamic bitrate and auto reconnect. Neither changes anything while you're live.
node tools\stream-overlays\use-hosted.js
node tools\stream-deck\network-friendly.js
for /f "tokens=4 delims==" %%a in ('ping -n 4 live.restream.io ^| find "Average"') do echo        Ping to Restream:%%a (under 80ms is good; much more and something else is using the internet).
echo.
echo  Ready. The overlays come from %SITE%: nothing to keep open on this PC (except the music player).
timeout /t 8 >nul
